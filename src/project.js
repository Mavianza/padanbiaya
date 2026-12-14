(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./solver.js"));
  else root.PadanProject = factory(root.PadanSolver);
})(globalThis, function (solver) {
  "use strict";

  const STORAGE_KEY = "padanbiaya.model.v1";
  const MAX_JSON_BYTES = 64 * 1024;
  const MAX_REPORT_BYTES = 256 * 1024;

  function demo(fail = false) {
    return solver.validateModel(fail ? {
      version: 1, objective: "min", rows: ["Tim A", "Tim B", "Tim C"],
      columns: ["Dokumentasi", "Desain", "Pengujian"],
      costs: [[2, null, null], [3, null, null], [null, 1, 4]],
    } : {
      version: 1, objective: "min", rows: ["Tim A", "Tim B", "Tim C", "Tim D"],
      columns: ["Dokumentasi", "Desain", "Pengujian", "Presentasi", "Cadangan"],
      costs: [[9, 2, 7, null, 10], [6, 4, 3, 7, 9], [5, 8, 1, 8, 6], [7, 6, 9, 4, 12]],
    });
  }

  function blocked(raw) {
    return typeof raw === "string" && /^(?:x|×)?$/i.test(raw.trim());
  }

  function parseCell(raw, i, j) {
    if (blocked(raw)) return null;
    if (typeof raw !== "string" || !/^\d{1,7}$/.test(raw.trim()) || Number(raw.trim()) > solver.MAX_VALUE) {
      throw new solver.InputError("Baris " + (i + 1) + ", kolom " + (j + 1) + ": gunakan integer 0–1.000.000 atau X.");
    }
    return Number(raw.trim());
  }

  function fromDraft(draft) {
    return solver.validateModel({
      version: 1, objective: draft.objective,
      rows: [...draft.rows], columns: [...draft.columns],
      costs: draft.costs.map((row, i) => row.map((value, j) => parseCell(value, i, j))),
    });
  }

  function toDraft(input) {
    const model = solver.validateModel(input);
    return { objective: model.objective, rows: [...model.rows], columns: [...model.columns],
      costs: model.costs.map(row => row.map(v => v === null ? "X" : String(v))) };
  }

  function nextLabel(list, prefix) {
    let index = list.length + 1;
    let name = prefix + " " + index;
    const existing = new Set(list.map(s => s.normalize("NFC").trim()));
    while (existing.has(name)) name = prefix + " " + ++index;
    return name;
  }

  function resized(draft, n, m) {
    if (!Number.isInteger(n) || !Number.isInteger(m) || n < 1 || m < 1 || n > solver.MAX_DIM || m > solver.MAX_DIM) {
      throw new solver.InputError("Ukuran matriks harus 1–12.");
    }
    const rows = draft.rows.slice(0, n), columns = draft.columns.slice(0, m);
    while (rows.length < n) rows.push(nextLabel(rows, "Personel"));
    while (columns.length < m) columns.push(nextLabel(columns, "Tugas"));
    const costs = Array.from({ length: n }, (_, i) =>
      Array.from({ length: m }, (_, j) => draft.costs[i]?.[j] ?? "X")
    );
    return { objective: draft.objective, rows, columns, costs };
  }

  function parseJSON(text) {
    if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_JSON_BYTES) {
      throw new solver.InputError("JSON model maksimal 64 KiB.");
    }
    let data;
    try { data = JSON.parse(text.replace(/^\uFEFF/, "")); }
    catch { throw new solver.InputError("JSON model tidak valid."); }
    return solver.validateModel(data);
  }

  function modelJSON(input) {
    return JSON.stringify(solver.validateModel(input), null, 2) + "\n";
  }

  function readStored(storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return { model: raw === null ? null : parseJSON(raw), error: null };
    } catch {
      return { model: null, error: "Model tersimpan tidak dapat dibaca; gunakan contoh atau impor JSON." };
    }
  }

  function saveStored(storage, input) {
    const serialized = modelJSON(input);
    try {
      storage.setItem(STORAGE_KEY, serialized);
      return true;
    } catch { return false; }
  }

  function quoteCSV(raw) {
    const safe = /^[\s\uFEFF]*[=+\-@]/u.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }

  function assignmentCSV(input, result) {
    const model = solver.validateModel(input);
    const proof = solver.verifyOptimal(model, result);
    if (!proof.valid) throw new solver.InputError("CSV hanya tersedia untuk penugasan optimum yang terverifikasi.");
    const lines = ["personel,tugas,nilai,tujuan"];
    for (let i = 0; i < model.rows.length; i++) {
      const j = result.assignment[i];
      lines.push([quoteCSV(model.rows[i]), quoteCSV(model.columns[j]), model.costs[i][j], model.objective].join(","));
    }
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function reportJSON(input, result) {
    const model = solver.validateModel(input);
    const proof = solver.verifyResult(model, result);
    if (!proof.valid) throw new solver.InputError("Laporan tidak dapat dibuat dari sertifikat yang tidak valid.");
    return JSON.stringify({
      format: "padanbiaya-report-v1", model, result, proof,
      reducedCosts: result.status === "optimal" ? solver.slacks(model, result) : null,
    }, null, 2) + "\n";
  }

  function verifyReport(text) {
    if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_REPORT_BYTES) {
      throw new solver.InputError("Laporan maksimal 256 KiB.");
    }
    let obj;
    try { obj = JSON.parse(text.replace(/^\uFEFF/, "")); }
    catch { throw new solver.InputError("JSON laporan tidak valid."); }
    if (!obj || typeof obj !== "object" || obj.format !== "padanbiaya-report-v1") {
      throw new solver.InputError("Format laporan tidak dikenal.");
    }
    const model = solver.validateModel(obj.model);
    const proof = solver.verifyResult(model, obj.result);
    if (!proof.valid) throw new solver.InputError("Sertifikat gagal: " + proof.reason);
    if (!obj.proof || Object.keys(obj.proof).length !== Object.keys(proof).length ||
        Object.entries(proof).some(([key, value]) => obj.proof[key] !== value)) {
      throw new solver.InputError("Ringkasan bukti dalam laporan tidak cocok.");
    }
    const reduced = obj.result.status === "optimal" ? solver.slacks(model, obj.result) : null;
    if (JSON.stringify(reduced) !== JSON.stringify(obj.reducedCosts)) {
      throw new solver.InputError("Matriks slack dalam laporan tidak cocok.");
    }
    return proof;
  }

  return { STORAGE_KEY, MAX_JSON_BYTES, MAX_REPORT_BYTES, demo, blocked, parseCell, fromDraft, toDraft, resized, parseJSON,
    modelJSON, readStored, saveStored, assignmentCSV, reportJSON, verifyReport };
});
