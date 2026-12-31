// Reads a file the user picks as text that parseHoldings() takes: a CSV or a backup as it is, and an Excel workbook (.xlsx,
// what most Indian brokers export) as tab-separated lines with a form feed between its sheets. An .xlsx is a zip of XML
// files, and browsers can unzip and parse both by themselves, so this needs no spreadsheet library. A file it can't read
// throws an Error whose message tells the user what to do instead.

const inflate = (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new window.DecompressionStream("deflate-raw"))).arrayBuffer();

// name → a function that gives the file's text, from the zip's own table of contents at its end.
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("not a zip");
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    const [method, size, name, extra, comment, start] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)];
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const data = bytes.subarray(from, from + size);
      return new TextDecoder().decode(method ? await inflate(data) : data);
    });
    at += 46 + name + extra + comment;
  }
  return files;
}

const tags = (node, name) => [...node.getElementsByTagNameNS("*", name)]; // some brokers' files prefix every tag
const words = (node) => tags(node, "t").map((t) => t.textContent).join("");
function parse(xml) {
  const page = new DOMParser().parseFromString(xml, "application/xml");
  if (tags(page, "parsererror").length) throw new Error("damaged"); // a browser hands over the rows before the damage as if they were all
  return page;
}
const oneLine = (text) => text.replace(/\s+/g, " ").trim();
// "C7" → 2: empty cells are left out of the file, so a cell's column comes from its address.
const columnOf = (address) => [...address.replace(/\d/g, "")].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

async function workbookText(bytes) {
  const files = unzip(bytes);
  const sheets = [...files.keys()].filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (!sheets.length) throw new Error("not a workbook");
  const shared = files.has("xl/sharedStrings.xml") ? tags(parse(await files.get("xl/sharedStrings.xml")()), "si").map(words) : [];
  const texts = await Promise.all(
    sheets.map(async (name) =>
      tags(parse(await files.get(name)()), "row")
        .map((row) => {
          const cells = [];
          tags(row, "c").forEach((cell, i) => {
            const value = tags(cell, "v")[0]?.textContent ?? "";
            const type = cell.getAttribute("t");
            cells[cell.getAttribute("r") ? columnOf(cell.getAttribute("r")) : i] = oneLine((type === "s" ? shared[value] : type === "inlineStr" ? words(cell) : value) ?? "");
          });
          return Array.from(cells, (cell) => cell ?? "").join("\t");
        })
        .join("\n")
    )
  );
  return texts.join("\f");
}

// The ".xls" that many Indian banks send is really a web page with a table in it. Rows that only hold another table
// are page layout.
function pageText(html) {
  const rows = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("tr")].filter((row) => !row.querySelector("table"));
  if (!rows.length) throw new Error("There is no table in that file. Open it in Excel or Google Sheets, save a copy as .xlsx or .csv, and upload the copy.");
  return rows.map((row) => [...row.cells].map((cell) => oneLine(cell.textContent)).join("\t")).join("\n");
}

export async function fileText(file) {
  if (file.size > 2e7) throw new Error("That file is over 20 MB, far too big to be a list of holdings.");
  const data = await file.arrayBuffer().catch(() => {
    throw new Error("The browser couldn't open that file. Save a copy of it on this device, and upload the copy.");
  });
  const bytes = new Uint8Array(data);
  const starts = (...first) => first.every((byte, i) => bytes[i] === byte);
  if (starts(0x50, 0x4b)) {
    if (!window.DecompressionStream) throw new Error("This browser is too old to open Excel files. Update it, or save the file as .csv and upload that.");
    return workbookText(bytes).catch(() => {
      throw new Error("That Excel file is damaged or isn't a workbook. Open it in Excel or Google Sheets, save it again as .xlsx or .csv, and upload the copy.");
    });
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Error("That is an old .xls file, or one locked with a password. Open it in Excel or Google Sheets, save a copy as .xlsx or .csv without a password, and upload the copy.");
  const text = new TextDecoder(starts(0xff, 0xfe) ? "utf-16le" : "utf-8").decode(bytes);
  if (text.startsWith("%PDF") || text.includes("\0")) throw new Error("A PDF or a picture can't be read here. Press Copy AI prompt, give it to any AI assistant together with the file, and paste its answer into the paste box.");
  return /^\s*</.test(text) ? pageText(text) : text;
}
