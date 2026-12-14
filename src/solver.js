(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PadanSolver = factory();
})(globalThis, function () {
  "use strict";

  const MAX_DIM = 12;
  const MAX_VALUE = 1_000_000;
  const MAX_POTENTIAL = 2 * MAX_DIM * MAX_VALUE;

  class InputError extends Error {
    constructor(message) {
      super(message);
      this.name = "InputError";
    }
  }

  function labels(raw, group) {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_DIM) {
      throw new InputError(group + " harus berjumlah 1–12.");
    }
    const used = new Set();
    return Array.from(raw, (value, i) => {
      if (typeof value !== "string") throw new InputError(group + " " + (i + 1) + " harus berupa teks.");
      const name = value.normalize("NFC").trim();
      if (!name || Array.from(name).length > 40 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(name)) {
        throw new InputError(group + " " + (i + 1) + " harus memiliki nama 1–40 karakter tanpa karakter kontrol.");
      }
      if (used.has(name)) throw new InputError(group + ' memiliki nama ganda: "' + name + '".');
      used.add(name);
      return name;
    });
  }

  function validateModel(data) {
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        Object.keys(data).sort().join(",") !== "columns,costs,objective,rows,version" || data.version !== 1) {
      throw new InputError("Format model tidak valid (diperlukan versi 1).");
    }
    if (!["min", "max"].includes(data.objective)) throw new InputError("Tujuan harus min atau max.");
    const rows = labels(data.rows, "Personel");
    const columns = labels(data.columns, "Tugas");
    if (!Array.isArray(data.costs) || data.costs.length !== rows.length) {
      throw new InputError("Jumlah baris matriks tidak cocok dengan personel.");
    }
    const costs = Array.from(data.costs, (row, i) => {
      if (!Array.isArray(row) || row.length !== columns.length) {
        throw new InputError("Panjang baris matriks " + (i + 1) + " tidak cocok.");
      }
      return Array.from(row, (value, j) => {
        if (value === null) return null;
        if (!Number.isSafeInteger(value) || value < 0 || value > MAX_VALUE) {
          throw new InputError("Nilai baris " + (i + 1) + ", kolom " + (j + 1) + " harus integer 0–1.000.000 atau X.");
        }
        return value === 0 ? 0 : value;
      });
    });
    return { version: 1, objective: data.objective, rows, columns, costs };
  }

  function transformed(model) {
    const values = model.costs.flat().filter(v => v !== null);
    const offset = model.objective === "max" ? Math.max(0, ...values) : 0;
    const matrix = model.costs.map(row => row.map(v =>
      v === null ? null : model.objective === "max" ? offset - v : v
    ));
    return { offset, matrix };
  }

  function neighbors(model, subset) {
    const adjacent = new Set();
    for (const i of subset) {
      for (let j = 0; j < model.columns.length; j++) {
        if (model.costs[i][j] !== null) adjacent.add(j);
      }
    }
    return Array.from(adjacent).sort((a, b) => a - b);
  }

  function idxList(a, max) {
    return Array.isArray(a) && a.length <= max &&
      Array.from(a).every(i => Number.isInteger(i) && i >= 0 && i < max) &&
      new Set(a).size === a.length;
  }

  function fail(reason) {
    return { valid: false, reason };
  }

  function verifyHall(input, result) {
    const model = validateModel(input);
    const witness = result?.witness;
    if (result?.status !== "infeasible" || !witness ||
        !idxList(witness.rows, model.rows.length) || witness.rows.length === 0 ||
        !idxList(witness.columns, model.columns.length)) {
      return fail("Format saksi ketidaklayakan tidak valid.");
    }
    const actual = neighbors(model, witness.rows);
    const listed = [...witness.columns].sort((a, b) => a - b);
    if (listed.length !== actual.length || listed.some((v, i) => v !== actual[i])) {
      return fail("Daftar tetangga tidak sama dengan semua tugas yang diizinkan.");
    }
    const deficit = witness.rows.length - actual.length;
    if (deficit <= 0 || witness.deficit !== deficit) return fail("Saksi tidak menunjukkan kekurangan tugas.");
    return { valid: true, kind: "hall", workers: witness.rows.length, neighbors: actual.length, deficit };
  }

  function verifyOptimal(input, result) {
    const model = validateModel(input);
    const n = model.rows.length, m = model.columns.length;
    const { matrix, offset } = transformed(model);
    if (result?.status !== "optimal" || !idxList(result.assignment, m) || result.assignment.length !== n) {
      return fail("Penugasan tidak mencakup semua personel secara unik.");
    }
    if (!Array.isArray(result.u) || result.u.length !== n || !Array.isArray(result.v) || result.v.length !== m ||
        [...result.u, ...result.v].some(v => !Number.isSafeInteger(v) || Math.abs(v) > MAX_POTENTIAL)) {
      return fail("Potensial dual tidak valid.");
    }
    if (result.offset !== offset || result.v.some(v => v > 0)) return fail("Transformasi atau tanda potensial kolom salah.");

    let originalTotal = 0, transformedTotal = 0, constraints = 0, tight = 0;
    for (let i = 0; i < n; i++) {
      const picked = result.assignment[i];
      if (matrix[i][picked] === null) return fail("Penugasan menggunakan pasangan terlarang.");
      originalTotal += model.costs[i][picked];
      transformedTotal += matrix[i][picked];
      for (let j = 0; j < m; j++) {
        if (matrix[i][j] === null) continue;
        const slack = matrix[i][j] - result.u[i] - result.v[j];
        constraints++;
        if (slack < 0) return fail("Pelanggaran kendala dual.");
        if (j === picked && slack !== 0) return fail("Pasangan terpilih tidak tight.");
        if (slack === 0) tight++;
      }
    }
    const used = new Set(result.assignment);
    for (let j = 0; j < m; j++) {
      if (!used.has(j) && result.v[j] !== 0) return fail("Potensial tugas tak terpakai harus nol.");
    }
    const dual = [...result.u, ...result.v].reduce((sum, v) => sum + v, 0);
    const objectiveBound = model.objective === "min" ? dual : n * offset - dual;
    if (dual !== transformedTotal || originalTotal !== objectiveBound ||
        result.total !== originalTotal || result.transformedTotal !== transformedTotal ||
        result.dual !== dual || result.bound !== objectiveBound) {
      return fail("Nilai primal dan batas dual tidak cocok.");
    }
    return { valid: true, kind: "dual", total: originalTotal, bound: objectiveBound,
      transformedTotal, dual, constraints, tight, gap: 0 };
  }

  function verifyResult(input, result) {
    if (result?.status === "infeasible") return verifyHall(input, result);
    return verifyOptimal(input, result);
  }

  function infeasible(model, rows, steps) {
    const unique = [...new Set(rows)].sort((a, b) => a - b);
    const columns = neighbors(model, unique);
    const result = { status: "infeasible", witness: { rows: unique, columns, deficit: unique.length - columns.length }, steps };
    const proof = verifyHall(model, result);
    if (!proof.valid) throw new Error("Saksi Hall internal tidak valid: " + proof.reason);
    return result;
  }

  function assignmentFrom(p, n) {
    const assignment = Array(n).fill(-1);
    for (let j = 1; j < p.length; j++) if (p[j] !== 0) assignment[p[j] - 1] = j - 1;
    return assignment;
  }

  function solve(input) {
    const model = validateModel(input);
    const n = model.rows.length, m = model.columns.length;
    const { matrix, offset } = transformed(model);
    const steps = [];
    if (n > m) return infeasible(model, model.rows.map((_, i) => i), steps);

    const u = Array(n + 1).fill(0), v = Array(m + 1).fill(0);
    const p = Array(m + 1).fill(0), way = Array(m + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      p[0] = i; // Kolom semu 0 mewakili akar jalur augmentasi.
      let j0 = 0;
      const minv = Array(m + 1).fill(Infinity);
      const used = Array(m + 1).fill(false);
      do {
        used[j0] = true;
        const i0 = p[j0];
        let delta = Infinity, j1 = -1;
        for (let j = 1; j <= m; j++) {
          if (used[j]) continue;
          const cost = matrix[i0 - 1][j - 1];
          if (cost !== null) {
            const cur = cost - u[i0] - v[j];
            if (cur < minv[j]) {
              minv[j] = cur;
              way[j] = j0;
            }
          }
          // Iterasi kolom menaik; seri mempertahankan kandidat pertama.
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
        if (j1 < 0 || !Number.isFinite(delta)) {
          const reached = [];
          for (let j = 0; j <= m; j++) if (used[j]) reached.push(p[j] - 1);
          return infeasible(model, reached, steps);
        }
        if (delta < 0) throw new Error("Slack internal negatif.");
        for (let j = 0; j <= m; j++) {
          if (used[j]) {
            u[p[j]] += delta;
            v[j] -= delta;
          } else if (Number.isFinite(minv[j])) minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);

      const path = [];
      do {
        const j1 = way[j0];
        path.push({ row: p[j1] - 1, column: j0 - 1 });
        p[j0] = p[j1];
        j0 = j1;
      } while (j0 !== 0);
      const matched = assignmentFrom(p, n);
      steps.push({
        number: i, row: i - 1, path: path.reverse(),
        partialTotal: matched.reduce((s, j, r) => s + (j < 0 ? 0 : model.costs[r][j]), 0),
        matched: i,
      });
    }

    const assignment = assignmentFrom(p, n);
    const total = assignment.reduce((s, j, i) => s + model.costs[i][j], 0);
    const transformedTotal = assignment.reduce((s, j, i) => s + matrix[i][j], 0);
    const dual = u.slice(1).concat(v.slice(1)).reduce((s, value) => s + value, 0);
    const result = {
      status: "optimal", assignment, total, transformedTotal, offset,
      u: u.slice(1), v: v.slice(1), dual,
      bound: model.objective === "min" ? dual : n * offset - dual,
      steps,
    };
    const proof = verifyOptimal(model, result);
    if (!proof.valid) throw new Error("Sertifikat optimalitas internal tidak valid: " + proof.reason);
    return result;
  }

  function slacks(input, result) {
    const model = validateModel(input);
    if (!verifyOptimal(model, result).valid) throw new Error("Sertifikat optimalitas tidak valid.");
    return transformed(model).matrix.map((row, i) => row.map((value, j) =>
      value === null ? null : value - result.u[i] - result.v[j]
    ));
  }

  return { MAX_DIM, MAX_VALUE, InputError, validateModel, solve, verifyResult, verifyOptimal, verifyHall, slacks, transformed };
});
