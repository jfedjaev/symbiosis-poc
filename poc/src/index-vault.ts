import { indexVault } from "./chroma-store.js";

const result = await indexVault();
console.log(JSON.stringify(result, null, 2));
