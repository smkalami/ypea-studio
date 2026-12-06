// The zip writer: its CRC-32 agrees with Node's, its headers read back, and a zip that it
// writes is opened by tar (bsdtar, which Windows 10 and later and macOS ship) when one is there.
// The folder of a project follows the project tree.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { crc32 as nodeCrc32 } from "node:zlib";
import { parseProject } from "../../engine/project.ts";
import { runProject } from "../../engine/run.ts";
import { parseResultFile } from "../../export/data.ts";
import { folderFiles } from "./share.ts";
import { crc32, zip } from "./zip.ts";

const FILES = [
  { path: "Project/Project.ypea.json", text: "{}\n" },
  { path: "Project/Data/Cities ä.csv", text: "x,y\n1,2\n" },
  { path: "Project/Solvers/GA 1/Run 1.json", text: "" },
];

test("the CRC-32 is the one that zlib computes", () => {
  for (const text of ["", "a", "hello", "x,y\n1,2\n", "ü".repeat(1000)]) {
    const bytes = new TextEncoder().encode(text);
    assert.equal(crc32(bytes), nodeCrc32(bytes), JSON.stringify(text.slice(0, 10)));
  }
});

test("each local header and central entry holds the name, the size and the CRC of its file", () => {
  const bytes = zip(FILES), view = new DataView(bytes.buffer), decode = new TextDecoder();
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), FILES.length);
  let entry = view.getUint32(end + 16, true);
  for (const file of FILES) {
    assert.equal(view.getUint32(entry, true), 0x02014b50);
    const nameLength = view.getUint16(entry + 28, true), local = view.getUint32(entry + 42, true);
    assert.equal(decode.decode(bytes.subarray(entry + 46, entry + 46 + nameLength)), file.path);
    assert.equal(view.getUint32(local, true), 0x04034b50);
    assert.equal(view.getUint16(local + 6, true), 0x0800, "UTF-8 names");
    const size = view.getUint32(local + 18, true), start = local + 30 + view.getUint16(local + 26, true);
    const data = bytes.subarray(start, start + size);
    assert.equal(decode.decode(data), file.text);
    assert.equal(view.getUint32(local + 14, true), nodeCrc32(data));
    entry += 46 + nameLength;
  }
});

test("tar opens the zip and gives back every file", (t) => {
  // the tar of Windows is bsdtar, and a GNU tar earlier on the PATH (Git Bash) reads no zip
  const tar = [process.env.SystemRoot && join(process.env.SystemRoot, "System32", "tar.exe"), "tar"].find((name) => name && /bsdtar|libarchive/i.test(spawnSync(name, ["--version"], { encoding: "utf8" }).stdout ?? ""));
  if (!tar) return t.skip("no bsdtar here");
  const folder = mkdtempSync(join(tmpdir(), "zip-spec-"));
  try {
    writeFileSync(join(folder, "test.zip"), zip(FILES));
    const out = spawnSync(tar, ["-xf", "test.zip"], { cwd: folder, encoding: "utf8", timeout: 20_000 });
    assert.equal(out.status, 0, out.stderr);
    for (const file of FILES) assert.equal(readFileSync(join(folder, file.path), "utf8"), file.text);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the folder of a project: the project file, the data as CSV, and each run under its solver", () => {
  const project = parseProject(JSON.parse(readFileSync(new URL("../../examples/tsp.json", import.meta.url), "utf8")));
  const twice = { ...project, experiments: [{ ...project.run, id: "b", name: "GA 1" }, { ...project.run, id: "c", name: "GA 1" }] };
  const result = runProject({ ...project, run: { ...project.run, budget: 200 } });
  const run = (experiment: string, number: number) => ({ v: 2 as const, projectId: "p", experiment, finished: number, project, result, number });
  const files = folderFiles(twice, [run("b", 2), run("b", 1), run("c", 1)]);
  const top = files[0].path.split("/")[0];
  assert.deepEqual(files.map((f) => f.path.slice(top.length + 1)), [
    `${top}.ypea.json`,
    ...(project.data ?? []).map((table) => `Data/${table.name}.csv`),
    "Solvers/GA 1/Run 1.json", "Solvers/GA 1/Run 2.json", "Solvers/GA 1 (2)/Run 1.json",
  ]);
  assert.ok(project.data?.length, "the example has data");
  assert.deepEqual(parseProject(JSON.parse(files[0].text)), twice);
  for (const file of files.filter((f) => f.path.includes("/Solvers/"))) assert.equal(parseResultFile(JSON.parse(file.text)).experiment, "GA 1");
});
