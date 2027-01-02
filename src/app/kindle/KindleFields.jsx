'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

export const shareHint = <>Choose <b>Kindle</b> in the share menu. Check <b>Author</b> and remove any .epub ending from <b>Title</b>.</>;

// The share sheet has no author field. Only write to the clipboard on request,
// in a separate tap so the Send button retains its own user activation.
export default function KindleFields({ title, author }) {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!notice?.copied) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function copy(field, value) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice({ field, copied: true });
    } catch {
      setNotice({ field, value });
    }
  }

  return (
    <div className="bl-kindle-fields">
      <div>
        {[['Title', title], ['Author', author]].map(([field, value]) => {
          if (!value) return null;
          const copied = notice?.copied && notice.field === field;
          const Icon = copied ? Check : Copy;
          return (
            <button type="button" key={field} onClick={() => copy(field, value)} title={value}>
              <Icon size={15} aria-hidden="true" />
              {copied ? field + ' copied' : 'Copy ' + field.toLowerCase()}
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        {notice && (notice.copied
          ? <>Paste into Kindle’s <b>{notice.field}</b> field.</>
          : <>Select and copy the {notice.field.toLowerCase()} manually. <b>{notice.value}</b></>)}
      </div>
    </div>
  );
}
