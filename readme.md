# PDF Master

A local-first, AI-ready PDF editor and toolbox.

## Features
Edit & fill native PDF fields, add borderless permanent text/signatures/checkbox marks, merge, split, compress, organize, locally save field drafts and export PDFs. Add text or PNG/JPEG watermarks with presets, page ranges, position, rotation, color, opacity and repeating patterns.

## AI through Remote Arc
Use a shared tab or Browser Runner. Upload a PDF, pin the Fields sidebar, fill labeled HTML inputs, and export. All controls use normal HTML semantics, accessible labels, and data-field identifiers. No separate MCP is necessary for basic edits.

## Limitations
Label suggestions require selectable PDF text, not OCR. Image-only scans need manual fields. PDF text content cannot be semantically replaced in this version. Typed signatures are not digital signatures. Strong image-based compression loses selectable text, native forms and links. Safe optimization might increase file size.

## Development

```bash
npm ci
npm run dev
npm run build
npm test
```

Deploy `dist/` as static Cloudflare Pages assets. Production Pages project: `pdf-master-sam` (`https://pdf-master-sam.pages.dev`).

Native AcroForm fields remain editable when exporting; newly added overlay text becomes permanent page content (no widget border or background). Text watermarks currently support Latin characters via Helvetica; image watermarks can contain any lettering rendered into a PNG/JPEG.
