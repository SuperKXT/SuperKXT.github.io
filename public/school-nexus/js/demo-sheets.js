/*
	Reads and writes the one-sheet .xlsx files that Import/Export uses, without a library.
	An .xlsx file is a zip of XML files. Browsers can already inflate those.
*/
(function () {
	"use strict";

	var text = new TextEncoder();

	function crc32(bytes) {
		var crc = -1;
		for (var i = 0; i < bytes.length; i++) {
			crc ^= bytes[i];
			for (var k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
		}
		return (crc ^ -1) >>> 0;
	}
	// Numbers in little-endian order, as [value, bytes] pairs.
	function pack(pairs) {
		var out = [];
		pairs.forEach(function (p) {
			for (var i = 0; i < p[1]; i++) out.push(Math.floor(p[0] / Math.pow(256, i)) % 256);
		});
		return new Uint8Array(out);
	}
	// The files go in as they are, uncompressed.
	function zip(files) {
		var parts = [], directory = [], offset = 0, size = 0;
		Object.keys(files).forEach(function (name) {
			var data = text.encode(files[name]), path = text.encode(name);
			// Version, flags, method, time, date (1 January 1980), checksum and sizes.
			var facts = [[20, 2], [0, 2], [0, 2], [0, 2], [33, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [path.length, 2], [0, 2]];
			var local = pack([[0x04034b50, 4]].concat(facts));
			var entry = pack([[0x02014b50, 4], [20, 2]].concat(facts, [[0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]));
			parts.push(local, path, data);
			directory.push(entry, path);
			offset += local.length + path.length + data.length;
			size += entry.length + path.length;
		});
		var count = Object.keys(files).length;
		return parts.concat(directory, pack([[0x06054b50, 4], [0, 4], [count, 2], [count, 2], [size, 4], [offset, 4], [0, 2]]));
	}
	function escapeXml(value) {
		return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
	}

	function write(rows) {
		var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
		var main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", pack = "http://schemas.openxmlformats.org/package/2006/";
		var type = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
		return new Blob(zip({
			"[Content_Types].xml": xml + '<Types xmlns="' + pack + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + type + 'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + type + 'worksheet+xml"/></Types>',
			"_rels/.rels": xml + '<Relationships xmlns="' + pack + 'relationships"><Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
			"xl/workbook.xml": xml + '<workbook xmlns="' + main + '" xmlns:r="' + rel + '"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
			"xl/_rels/workbook.xml.rels": xml + '<Relationships xmlns="' + pack + 'relationships"><Relationship Id="rId1" Type="' + rel + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
			"xl/worksheets/sheet1.xml": xml + '<worksheet xmlns="' + main + '"><sheetData>' + rows.map(function (row) {
				return "<row>" + row.map(function (value) {
					if (value == null || value === "") return "<c/>";
					return typeof value === "number" ? "<c><v>" + value + "</v></c>" : '<c t="inlineStr"><is><t xml:space="preserve">' + escapeXml(value) + "</t></is></c>";
				}).join("") + "</row>";
			}).join("") + "</sheetData></worksheet>"
		}), { type: type + "sheet" });
	}

	// Answers with a function that gives the text of one file in the zip.
	function unzip(buffer) {
		var view = new DataView(buffer), end = buffer.byteLength - 22, files = {};
		while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
		if (end < 0) throw new Error("Not a zip file");
		var at = view.getUint32(end + 16, true);
		for (var n = view.getUint16(end + 10, true); n > 0; n--) {
			var length = view.getUint16(at + 28, true);
			files[new TextDecoder().decode(new Uint8Array(buffer, at + 46, length))] = { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) };
			at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
		}
		return function (name) {
			var file = files[name];
			if (!file) return Promise.resolve("");
			var data = new Uint8Array(buffer, file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true), file.size);
			var stream = new Blob([data]).stream();
			return new Response(file.method === 8 ? stream.pipeThrough(new DecompressionStream("deflate-raw")) : stream).text();
		};
	}
	function parse(xml) {
		return new DOMParser().parseFromString(xml, "application/xml");
	}
	function allText(node) {
		return Array.prototype.map.call(node.getElementsByTagNameNS("*", "t"), function (t) { return t.textContent; }).join("");
	}

	// Takes the file as a data: address and gives its first sheet, as rows of cells.
	function read(address) {
		return fetch(address).then(function (r) { return r.arrayBuffer(); }).then(function (buffer) {
			var file = unzip(buffer);
			return Promise.all([file("xl/worksheets/sheet1.xml"), file("xl/sharedStrings.xml")]);
		}).then(function (parts) {
			if (!parts[0]) throw new Error("No sheet");
			var shared = parts[1] ? Array.prototype.map.call(parse(parts[1]).getElementsByTagNameNS("*", "si"), allText) : [];
			return Array.prototype.map.call(parse(parts[0]).getElementsByTagNameNS("*", "row"), function (row) {
				var out = [], next = 0;
				Array.prototype.forEach.call(row.getElementsByTagNameNS("*", "c"), function (cell) {
					var letters = (cell.getAttribute("r") || "").replace(/\d/g, "");
					// "AB" is column 28. A cell without a place follows the one before it.
					if (letters) next = letters.split("").reduce(function (n, c) { return n * 26 + c.charCodeAt(0) - 64; }, 0) - 1;
					var value = cell.getElementsByTagNameNS("*", "v")[0], type = cell.getAttribute("t");
					out[next++] = type === "inlineStr" ? allText(cell) : !value ? "" : type === "s" ? shared[+value.textContent] : type === "str" ? value.textContent : +value.textContent;
				});
				return out;
			});
		});
	}

	window.demoSheets = { read: read, write: write };
})();
