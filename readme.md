# PDF Master

A local-first, AI-ready PDF editor and toolbox.

## Features
Edit & fill native PDF fields, add borderless permanent text/signatures/checkbox marks, merge, split, compress, organize, locally save field drafts and export PDFs. Add text or PNG/JPEG watermarks with presets, page ranges, position, rotation, color, opacity and repeating patterns.

## Local PDF Workspace

The app has an IndexedDB workspace at `https://pdf-master-sam.pages.dev/#workspace`.
Import PDFs, browse first-page thumbnails, open a full-page preview (with navigation), rename and delete files.
From the workspace you can open any PDF in Edit & Fill, Watermark, Merge, Split, Compress or Organize.
Every PDF-producing tool now offers **Save to Workspace** (default, no download) and a separate **Download** action.
Saved results become independent PDF versions with parent IDs and can be used in subsequent tools, including as multiple merge inputs.
Watermarks can be dragged onto a page in single-stamp mode; the normalized position is written into the final PDF.

The workspace is **local to the current browser and `pages.dev` origin**, not cloud storage or account sync.
Clearing site data, using private browsing or switching browsers/devices can make your documents unavailable.
For sensitive documents, delete the workspace copy after use and download an independent backup if needed.
Workspaces on the old `pdf-master-1o6.pages.dev` origin do not transfer automatically to the new origin.
Normal PDF operations never upload file contents to PDF Master servers.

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
