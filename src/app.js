(() => {
  "use strict";
  const S = globalThis.PadanSolver;
  const P = globalThis.PadanProject;
  const { createApp, ref, computed } = Vue;
  const fmt = new Intl.NumberFormat("id-ID");

  function localStore() {
    try { return window.localStorage; }
    catch { return null; }
  }

  createApp({
    setup() {
      const storage = localStore();
      const saved = P.readStored(storage);
      const draft = ref(P.toDraft(saved.model || P.demo()));
      const outcome = ref(null);
      const solvedModel = ref(null);
      const busy = ref(false);
      const fileInput = ref(null);
      const status = ref(saved.error ? { kind: "error", text: saved.error } :
        saved.model ? { kind: "neutral", text: "Model terakhir dipulihkan. Hitung kembali untuk melihat hasil." } :
        { kind: "neutral", text: "Matriks contoh siap diedit. Jalankan pencarian untuk melihat penugasan." });

      const sizes = Array.from({ length: S.MAX_DIM }, (_, i) => i + 1);
      const validation = computed(() => {
        try { return { model: P.fromDraft(draft.value), error: null }; }
        catch (err) { return { model: null, error: err.message }; }
      });
      const blockedCount = computed(() => draft.value.costs.flat().filter(P.blocked).length);
      const matrixWidth = computed(() => (132 + 109 * draft.value.columns.length) + "px");
      const proof = computed(() => outcome.value ? S.verifyResult(solvedModel.value, outcome.value) : null);
      const isOptimal = computed(() => outcome.value?.status === "optimal" && proof.value?.valid);
      const isInfeasible = computed(() => outcome.value?.status === "infeasible" && proof.value?.valid);
      const pairs = computed(() => !isOptimal.value ? [] : outcome.value.assignment.map((j, i) => ({
        row: i, column: j, person: solvedModel.value.rows[i], job: solvedModel.value.columns[j],
        value: solvedModel.value.costs[i][j],
      })));
      const unused = computed(() => {
        if (!isOptimal.value) return [];
        const used = new Set(outcome.value.assignment);
        return solvedModel.value.columns.filter((_, j) => !used.has(j));
      });
      const reduced = computed(() => isOptimal.value ? S.slacks(solvedModel.value, outcome.value) : []);
      const witnessPeople = computed(() => !isInfeasible.value ? [] :
        outcome.value.witness.rows.map(i => solvedModel.value.rows[i]));
      const witnessJobs = computed(() => !isInfeasible.value ? [] :
        outcome.value.witness.columns.map(j => solvedModel.value.columns[j]));

      function say(text, kind = "neutral") {
        status.value = { text, kind };
      }

      function clearResult() {
        outcome.value = null;
        solvedModel.value = null;
      }

      function changed() {
        clearResult();
        say("Matriks berubah. Hitung ulang; hasil lama tidak dapat diunduh.");
      }

      function resize(n, m) {
        if (busy.value) return;
        try {
          draft.value = P.resized(draft.value, Number(n), Number(m));
          changed();
        } catch (err) { say(err.message, "error"); }
      }

      function invalidCell(value) {
        try { P.parseCell(value, 0, 0); return false; }
        catch { return true; }
      }

      function selected(i, j) {
        return isOptimal.value && outcome.value.assignment[i] === j;
      }

      function witnessRow(i) {
        return isInfeasible.value && outcome.value.witness.rows.includes(i);
      }

      function witnessColumn(j) {
        return isInfeasible.value && outcome.value.witness.columns.includes(j);
      }

      function saveModel() {
        if (busy.value) return;
        if (!validation.value.model) { say(validation.value.error, "error"); return; }
        const ok = P.saveStored(storage, validation.value.model);
        say(ok ? "Model valid tersimpan di browser." : "Penyimpanan browser tidak tersedia. Unduh Model JSON untuk menyimpan salinan.",
          ok ? "success" : "warning");
      }

      function loadDemo(fail) {
        if (busy.value) return;
        draft.value = P.toDraft(P.demo(fail));
        clearResult();
        say(fail ? "Contoh buntu dimuat. Dua personel hanya memiliki satu tugas yang diizinkan." :
          "Contoh normal dimuat. Hitung untuk menemukan total biaya minimum.");
      }

      function run() {
        if (busy.value) return;
        clearResult();
        const model = validation.value.model;
        if (!model) { say(validation.value.error, "error"); return; }
        try {
          const result = S.solve(model);
          const checked = S.verifyResult(model, result);
          if (!checked.valid) throw new Error("Sertifikat hasil tidak lolos verifikasi.");
          solvedModel.value = model;
          outcome.value = result;
          const ok = P.saveStored(storage, model);
          const suffix = ok ? " Model tersimpan." : " Penyimpanan lokal tidak tersedia; unduh model bila perlu.";
          say(result.status === "optimal" ? "Sertifikat optimalitas lulus." + suffix :
            "Saksi ketidaklayakan lulus; semua personel tidak dapat dipasangkan." + suffix,
            result.status === "optimal" ? "success" : "warning");
        } catch (err) {
          clearResult();
          say("Perhitungan tidak dapat diselesaikan. " + err.message, "error");
        }
      }

      async function importModel(event) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file || busy.value) return;
        busy.value = true;
        say("Membaca model JSON…");
        try {
          if (!file.size || file.size > P.MAX_JSON_BYTES) throw new S.InputError("JSON maksimal 64 KiB dan tidak boleh kosong.");
          const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
          const model = P.parseJSON(text);
          draft.value = P.toDraft(model);
          clearResult();
          const ok = P.saveStored(storage, model);
          say("Model diimpor: " + file.name + (ok ? ". Tersimpan di browser." : ". Penyimpanan lokal tidak tersedia."),
            ok ? "success" : "warning");
        } catch (err) {
          say("Impor gagal. " + (err instanceof TypeError ? "Gunakan JSON UTF-8 yang valid." : err.message) +
            " Model dan hasil sebelumnya tetap.", "error");
        } finally { busy.value = false; }
      }

      function download(content, name, mime) {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }

      function exportModel() {
        if (busy.value) return;
        if (!validation.value.model) { say(validation.value.error, "error"); return; }
        download(P.modelJSON(validation.value.model), "padanbiaya-model.json", "application/json");
      }

      function exportCSV() {
        if (busy.value || !isOptimal.value) return;
        try {
          download(P.assignmentCSV(solvedModel.value, outcome.value), "padanbiaya-hasil.csv", "text/csv;charset=utf-8");
        } catch (err) { say(err.message, "error"); }
      }

      function exportReport() {
        if (busy.value || !proof.value?.valid) return;
        try {
          download(P.reportJSON(solvedModel.value, outcome.value), "padanbiaya-bukti.json", "application/json");
        } catch (err) { say(err.message, "error"); }
      }

      function stepLabel(step) {
        return step.path.map(p => solvedModel.value.rows[p.row] + " → " + solvedModel.value.columns[p.column]).join("; ");
      }

      return {
        draft, outcome, solvedModel, busy, fileInput, status, sizes, validation, blockedCount, matrixWidth,
        proof, isOptimal, isInfeasible, pairs, unused, reduced, witnessPeople, witnessJobs,
        format: value => fmt.format(value), isBlocked: P.blocked, invalidCell, selected, witnessRow, witnessColumn,
        changed, resize, saveModel, loadDemo, run, importModel, exportModel, exportCSV, exportReport, stepLabel,
      };
    },
  }).mount("#app");
})();
