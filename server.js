// Cold Email Tool: one small Express server + a static frontend. No API keys required.
const path = require("path");
const fs = require("fs");
// Load .env if present (tiny loader so we need no extra dependency)
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]])
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const express = require("express");
const multer = require("multer");
const { extractProfile } = require("./lib/extract");
const { rankPeople, getPerson, stats } = require("./lib/match");
const { compose, polishWithOllama } = require("./lib/compose");
const { findEmail } = require("./lib/emailfinder");
const mailer = require("./lib/mailer");
const store = require("./lib/store");

// PDF -> text with unpdf (maintained build of Mozilla's pdf.js; ESM, so loaded with import())
let unpdfPromise;
async function pdfToText(buf) {
  unpdfPromise ||= (async () => {
    const unpdf = await import("unpdf");
    // Load PDF.js's worker up front, written as a plain import so hosts like Vercel include the file
    // in the deployment. PDF.js then runs it in the same process instead of searching the disk for it.
    globalThis.pdfjsWorker =
      await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    // The legacy build of PDF.js supports Node 20 as well as newer versions.
    unpdf.definePDFJSModule(() => import("pdfjs-dist/legacy/build/pdf.mjs"));
    return unpdf;
  })();
  const { extractText, getDocumentProxy } = await unpdfPromise;
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  return (await extractText(pdf, { mergePages: true })).text;
}

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const emailCache = new Map(); // domain+name -> result (avoid repeat DNS lookups)
const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    console.error(e);
    res.status(500).json({ error: e.message });
  });

// Config the UI needs (send mode, whether a local LLM is wired up)
app.get("/api/config", (req, res) =>
  res.json({
    sendMode: mailer.mode(),
    testRecipient: process.env.TEST_RECIPIENT || process.env.SMTP_USER || null,
    smtp: !!(process.env.SMTP_HOST && process.env.SMTP_USER),
    llm: !!process.env.OLLAMA_URL,
    ...stats(),
  }),
);

// Step 1: CV (PDF or pasted text) + answers -> extracted facts
app.post(
  "/api/profile/extract",
  upload.single("cv"),
  wrap(async (req, res) => {
    let text = req.body.cvText || "";
    if (req.file) {
      if (!/pdf/i.test(req.file.mimetype))
        return res
          .status(400)
          .json({ error: "Please upload a PDF, or paste your CV as text." });
      text = await pdfToText(req.file.buffer);
    }
    const answers = req.body.answers ? JSON.parse(req.body.answers) : {};
    res.json({ profile: extractProfile(text, answers), chars: text.length });
  }),
);

// Step 2: ranked people
app.post("/api/match", (req, res) => {
  const profile = req.body.profile || {};
  // Three ranked lists, so founders aren't buried under recruiters (and vice versa)
  res.json({
    all: rankPeople(profile, { limit: 80 }),
    founder: rankPeople(profile, { limit: 60, kind: "founder" }),
    talent: rankPeople(profile, { limit: 80, kind: "talent" }),
  });
});

// Profile view
app.get(
  "/api/person/:id",
  wrap(async (req, res) => {
    const p = getPerson(req.params.id);
    if (!p) return res.status(404).json({ error: "Not found" });
    res.json(p);
  }),
);

// Email finding for one person (pattern + MX; SMTP probe only if enabled on the server)
app.get(
  "/api/person/:id/email",
  wrap(async (req, res) => {
    const p = getPerson(req.params.id);
    if (!p) return res.status(404).json({ error: "Not found" });
    const key = p.startup.domain + "|" + p.founder.name;
    if (!emailCache.has(key))
      emailCache.set(
        key,
        await findEmail(p.founder.name, p.startup.domain, {
          probe: process.env.SMTP_PROBE === "on",
        }),
      );
    res.json(emailCache.get(key));
  }),
);

// Step 3: draft
app.post(
  "/api/draft",
  wrap(async (req, res) => {
    const { profile, person } = req.body;
    const p = getPerson(person.id);
    if (!p) return res.status(404).json({ error: "Not found" });
    let draft = compose(profile, person, p.startup);
    if (req.body.polish) draft = await polishWithOllama(draft);
    res.json(draft);
  }),
);

// Step 3b: send (test mode redirects to your own inbox)
app.post(
  "/api/send",
  wrap(async (req, res) => {
    const {
      personId,
      founderName,
      founderEmail,
      company,
      role,
      subject,
      body,
      fromName,
    } = req.body;
    if (!subject || !body)
      return res.status(400).json({ error: "Subject and body are required." });
    const r = await mailer.send({
      founderEmail,
      founderName,
      subject,
      body,
      fromName,
    });
    const rec = store.upsert(personId, {
      status: "Sent",
      name: founderName,
      company,
      role,
      subject,
      body,
      founderEmail,
      sentAt: new Date().toISOString(),
      send: r,
    });
    res.json({ ...r, record: rec });
  }),
);

// Step 4: tracking
app.get("/api/outreach", (req, res) => res.json(store.all()));
app.post("/api/outreach/:id", (req, res) =>
  res.json(store.upsert(req.params.id, req.body)),
);
app.delete("/api/outreach/:id", (req, res) => {
  store.remove(req.params.id);
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(
    `Cold Email Tool on http://localhost:${PORT}  (send mode: ${mailer.mode()})`,
  ),
);
