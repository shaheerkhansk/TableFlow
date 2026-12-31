import { handle, json, signedIn } from "@/lib/http";

// Works even when the restaurant is on hold, so the screen can say why.
export const GET = handle(async () => json((await signedIn()).account, { headers: { "Cache-Control": "no-store" } }));
