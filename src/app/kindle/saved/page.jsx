'use client';

import Link from 'next/link';
import { useContext } from 'react';
import { ArrowLeft } from 'lucide-react';
import { LibraryContext, BookCard, useReadingPosition } from '../Library';

export default function Saved() {
  useReadingPosition();
  const { saved, searchUrl } = useContext(LibraryContext);
  return (
    <main className="bl-content bl-saved bl-enter">
      <Link className="bl-back" replace href={searchUrl}><ArrowLeft/> Back to search</Link>
      <h1>Saved books</h1>
      {saved.length ? <div className="bl-grid">{saved.map(book => <BookCard book={book} key={book.id}/>)}</div> :
        <p>Tap the bookmark beside a title to save it here on this browser.</p>}
    </main>
  );
}
