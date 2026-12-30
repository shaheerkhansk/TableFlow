import { ApiError, str, uuid } from "./http";

export function itemFields(b: Record<string, any>) {
  if (!Number.isInteger(b.priceMinor) || b.priceMinor < 0 || b.priceMinor > 100_000_000) throw new ApiError(400, "Enter a valid price.");
  const image = str(b.imageUrl, "Picture", 500, false);
  if (image && !/^(https:\/\/|\/api\/images\/|\/demo\/)/.test(image)) throw new ApiError(400, "Picture address must start with https://");
  return [uuid(b.categoryId), str(b.name, "Name", 100), str(b.description, "Description", 300, false), b.priceMinor, image || null, b.available !== false];
}
