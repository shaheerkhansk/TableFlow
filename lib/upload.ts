"use client";
/** Shrinks a phone photo to a small JPEG (PNG stays PNG to keep logo transparency) and uploads it. */
export async function uploadPicture(file: File, max = 800): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const g = c.getContext("2d")!;
  const png = file.type === "image/png" && max <= 400;
  if (!png) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't read that picture."))), png ? "image/png" : "image/jpeg", 0.82));
  const res = await fetch("/api/admin/upload", { method: "POST", body: blob });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || "Upload failed.");
  return out.url;
}
