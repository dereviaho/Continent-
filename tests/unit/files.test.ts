import { describe, expect, it } from "vitest";
import { mimeCompatible, resolveDeclaredMime, safeFileName, sniffMime, sha256Hex } from "@/lib/files";

const b = (...x: number[]) => new Uint8Array([...x, ...new Array(32).fill(0)]);

describe("перевірка файлів", () => {
  it("визначає тип за сигнатурою", () => {
    expect(sniffMime(b(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffMime(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffMime(b(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31))).toBe("application/pdf");
    const heic = new Uint8Array(32);
    heic.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
    expect(sniffMime(heic)).toBe("image/heic");
    expect(sniffMime(b(0x4d, 0x5a))).toBeNull(); // .exe
  });
  it("підміна розширення відхиляється", () => {
    expect(mimeCompatible("image/jpeg", "application/pdf")).toBe(false);
    expect(mimeCompatible("image/heif", "image/heic")).toBe(true);
    expect(mimeCompatible("image/jpeg", null)).toBe(false);
  });
  it("тип за розширенням, якщо браузер не передав", () => {
    expect(resolveDeclaredMime("IMG_0001.HEIC", "")).toBe("image/heic");
    expect(resolveDeclaredMime("nakladna.xlsx", undefined)).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(resolveDeclaredMime("virus.exe", "application/x-msdownload")).toBeNull();
  });
  it("безпечне імʼя файлу", () => {
    expect(safeFileName("../../etc/passwd")).not.toContain("/");
  });
  it("sha256", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
