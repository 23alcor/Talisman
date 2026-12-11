import { getDocumentProxy } from 'unpdf';

const MAX_UPLOAD = 10_000_000, MAX_TEXT = 1_500_000;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export async function extractTranscript(req) {
  const chunks = []; let size = 0;
  if (!req.body) throw fail('Choose a PDF file.');
  const reader = req.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_UPLOAD + 65_536) { await reader.cancel(); throw fail('PDF uploads must be 10 MB or smaller.', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const part of chunks) { bytes.set(part, offset); offset += part.byteLength; }
  let form;
  try { form = await new Response(bytes, { headers: req.headers }).formData(); }
  catch { throw fail('Invalid PDF upload.'); }
  const files = form.getAll('file');
  if (files.length !== 1 || typeof files[0]?.arrayBuffer !== 'function') throw fail('Upload one PDF in the file field.');
  const file = files[0];
  if (!/\.pdf$/i.test(file.name) || !file.size || file.size > MAX_UPLOAD) throw fail('Choose a PDF of up to 10 MB.', file.size > MAX_UPLOAD ? 413 : 400);
  const pdfBytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(pdfBytes.slice(0, 5)) !== '%PDF-') throw fail('This file is not a PDF.');
  let pdf;
  try {
    pdf = await getDocumentProxy(pdfBytes, { isEvalSupported: false, maxImageSize: 1_000_000 });
    if (pdf.numPages > 200) throw fail('PDFs must have 200 pages or fewer.', 413);
    const pages = []; let textBytes = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i), content = await page.getTextContent();
      const text = content.items.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('');
      textBytes += new TextEncoder().encode(text).length + 2;
      if (textBytes > MAX_TEXT) throw fail('Extracted text exceeds the 1.5 MB transcript limit.', 413);
      pages.push(text); page.cleanup();
    }
    const transcript = pages.join('\n\n').trim();
    if (!transcript) throw fail('No text found. Scanned PDFs need OCR before uploading.');
    const hash = await crypto.subtle.digest('SHA-256', pdfBytes);
    const capture_id = 'pdf-' + Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
    return { transcript, capture_id, target: form.get('target'), source: form.get('source'), final: true };
  } catch (error) {
    if (error.status) throw error;
    throw fail('Could not read this PDF. Use an unencrypted PDF with selectable text.');
  } finally { if (pdf) await pdf.loadingTask.destroy(); }
}
