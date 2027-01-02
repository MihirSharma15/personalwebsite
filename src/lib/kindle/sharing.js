export const amazon = 'https://www.amazon.com/sendtokindle';
export const epubType = 'application/epub+zip';
export const accept = '.epub,' + epubType;

export function epubFile(data, title) {
  const name = title.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-');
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
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (error) {
    return error?.name === 'AbortError' ? 'closed' : 'unavailable';
  }
}
