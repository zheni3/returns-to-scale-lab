import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const placeholder = '<meta name="feedback-endpoint" content="">';
const siteFiles = [
  "styles.css",
  "app.js",
  "materials/teaching-notes.md",
  "assets/noto-serif-sc-headings.woff2",
  "assets/OFL-NotoSerifSC.txt",
];

const endpointValue = process.env.PUBLIC_FEEDBACK_URL?.trim();
if (!endpointValue) {
  throw new Error("Set PUBLIC_FEEDBACK_URL to the public feedback endpoint.");
}

const endpoint = new URL(endpointValue);
const localHttp = process.env.ALLOW_LOCAL_FEEDBACK === "1" &&
  endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1";
if ((!localHttp && endpoint.protocol !== "https:") ||
    endpoint.pathname !== "/api/feedback" ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
  throw new Error("Use a full HTTPS URL ending in /api/feedback, without credentials, query, or fragment.");
}

const index = await readFile(new URL("./index.html", import.meta.url), "utf8");
if (!index.includes(placeholder)) {
  throw new Error("The feedback-endpoint placeholder is missing from index.html.");
}

const destination = resolve(process.argv[2] ?? "dist-pages");
await mkdir(destination, { recursive: true });
if ((await readdir(destination)).length) {
  throw new Error("Use an empty output directory so only site files can be published.");
}

await Promise.all(["materials", "assets"].map((folder) => mkdir(join(destination, folder))));
await Promise.all([
  writeFile(join(destination, "index.html"), index.replace(
    placeholder,
    () => '<meta name="feedback-endpoint" content="' + endpoint.href + '">',
  ), "utf8"),
  ...siteFiles.map((relativePath) => copyFile(
    new URL("./" + relativePath, import.meta.url), join(destination, relativePath),
  )),
]);
