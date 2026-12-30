import { ApiError, handle, json, staff } from "@/lib/http";

function sniff(b: Buffer) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

export const POST = handle(async (req) => {
  const s = await staff(true);
  if (Number(req.headers.get("content-length") ?? 0) > 600_000) throw new ApiError(413, "Picture is too large.");
  const bytes = Buffer.from(await req.arrayBuffer());
  const type = sniff(bytes); // trust the file's contents, not the declared type
  if (!type) throw new ApiError(400, "Upload a JPEG, PNG or WebP picture.");
  if (bytes.length > 600_000) throw new ApiError(413, "Picture is too large.");
  const id = await s.db(async (c) => (await c.query("insert into menu_images (restaurant_id,content_type,bytes) values (current_restaurant_id(),$1,$2) returning id", [type, bytes])).rows[0].id);
  return json({ url: `/api/images/${id}` }, { status: 201 });
});
