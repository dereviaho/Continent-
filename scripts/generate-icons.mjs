// Генерація PNG-іконок PWA з SVG (npm run icons)
import sharp from "sharp";
import { readFileSync } from "node:fs";

const svg = readFileSync("public/icons/favicon.svg");
// maskable: логотип з запасом безпечної зони
const maskable = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#24272B"/><g transform="translate(76 76) scale(0.703)"><path d="M226 168a96 96 0 1 0 0 176" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round"/><path d="M352 168a96 96 0 1 0 0 176" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round" opacity=".55"/></g></svg>`);
const apple = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#24272B"/><path d="M226 168a96 96 0 1 0 0 176" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round"/><path d="M352 168a96 96 0 1 0 0 176" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round" opacity=".55"/></svg>`);

await sharp(svg).resize(192, 192).png().toFile("public/icons/icon-192.png");
await sharp(svg).resize(512, 512).png().toFile("public/icons/icon-512.png");
await sharp(maskable).resize(512, 512).png().toFile("public/icons/maskable-512.png");
await sharp(apple).resize(180, 180).png().toFile("public/icons/apple-touch-icon.png");
await sharp(svg).resize(32, 32).png().toFile("public/icons/favicon-32.png");
console.log("icons generated");
