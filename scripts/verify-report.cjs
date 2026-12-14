const fs = require("node:fs");
const P = require("../src/project.js");

if (process.argv.length !== 3) {
  console.error("Cara pakai: node scripts/verify-report.cjs <padanbiaya-bukti.json>");
  process.exitCode = 2;
} else {
  try {
    const path = process.argv[2];
    const info = fs.statSync(path);
    if (!info.isFile() || info.size === 0 || info.size > P.MAX_REPORT_BYTES) {
      throw new Error("Laporan harus berupa file JSON maksimal 256 KiB.");
    }
    const bytes = fs.readFileSync(path);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const proof = P.verifyReport(text);
    if (proof.kind === "dual") {
      console.log("SERTIFIKAT VALID: total " + proof.total + ", batas " + proof.bound + ", gap " + proof.gap + ".");
    } else {
      console.log("SAKSI HALL VALID: " + proof.workers + " personel, " + proof.neighbors +
                  " tugas, kekurangan " + proof.deficit + ".");
    }
  } catch (error) {
    console.error("VERIFIKASI GAGAL: " + error.message);
    process.exitCode = 1;
  }
}
