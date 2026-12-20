/**
 * Downloads a report as a Word file. With `edits`, the unsaved text and options on screen are used;
 * without, the saved report is used. Throws with the server's message on failure.
 */
export async function downloadReportDocx(id: string, edits?: { narrative: unknown; options: unknown }): Promise<void> {
  const res = await fetch(`/api/reports/${id}/docx`, edits
    ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(edits) }
    : { method: "GET" });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const j = await res.json();
      msg = j?.error?.message ?? j?.error ?? j?.message ?? msg;
    } catch {}
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "report.docx";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
