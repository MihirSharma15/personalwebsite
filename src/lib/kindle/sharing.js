export const amazon = 'https://www.amazon.com/sendtokindle';
export const epubType = 'application/epub+zip';
export const accept = '.epub,' + epubType;

export function epubFile(data, title) {
  const name = title.replace(/(?:\s*\.epub)+$/i, '').replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Your EPUB';
  // Keep room for the extension on phones with a 255-byte filename limit.
  const { read } = new TextEncoder().encodeInto(name, new Uint8Array(240));
  return new File([data], name.slice(0, read) + '.epub', { type: epubType });
}

export function canShareEpub(file) {
  try {
    return Boolean(navigator.share && navigator.canShare?.({ files: [file] }));
  } catch {
    return false;
  }
}

// Call directly from a tap. Safari needs the user's activation to open the share menu.
export async function shareEpub(file, title) {
  try {
    // WKShareSheet adds a title as a separate text attachment. Give Kindle
    // just the EPUB there. Other targets may accept a separate title hint.
    const apple = navigator.vendor === 'Apple Computer, Inc.' || /iPhone|iPad|iPod/.test(navigator.userAgent);
    await navigator.share(apple ? { files: [file] } : { files: [file], title });
    return 'shared';
  } catch (error) {
    return error?.name === 'AbortError' ? 'closed' : 'unavailable';
  }
}
