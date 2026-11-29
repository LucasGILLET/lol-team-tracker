import { handle } from "../../server/app";

// Netlify Function (format v2) : reçoit toutes les requêtes /api/*.
export default (req: Request) => handle(req);

export const config = { path: "/api/*" };
