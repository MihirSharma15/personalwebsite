import PhotoForm from './PhotoForm';
import './carthing.css';

export const metadata = {
  title: 'Photo Drop',
  description: 'Send a one-time photo and note to my Spotify Car Thing.',
};
// Optional project introduction and photograph supplied by Mihir.
const story = { introduction: '', image: '', alt: '' };

export default function CarThing() {
  return (
    <main className="photo-drop">
      <header>
        <h1>
          Send a photo to my <em>frame</em>
        </h1>
        <p>It can pop up once on my Spotify Car Thing, then my album picks up where it left off.</p>
        {story.introduction && <a href="#send-photo">Jump to the form</a>}
      </header>
      {story.introduction && (
        <article>
          {story.introduction}
          {story.image && <img src={story.image} alt={story.alt} />}
        </article>
      )}
      <PhotoForm />
      <details>
        <summary>Who can see my photo?</summary>
        <p>
          Anyone near the screen can see it. Submissions go straight to the frame without review. There's no
          public gallery. Only the newest photo waits for delivery, for up to 24 hours. If someone else sends
          one first, yours might never appear.
        </p>
        <p>
          The site keeps a small, private display copy without camera or location data. A newer photo replaces
          it. Expired copies are blocked immediately and queued for deletion. Storage cleanup can take extra
          time. There’s no separate app backup. A receipt and upload limits help prevent duplicates and abuse.
        </p>
        <p>
          For removal,{' '}
          <a href="mailto:mihirxsharma15@gmail.com?subject=Photo%20Drop%20removal">email Mihir</a> with your
          receipt. An offline frame receives removals when it reconnects.
        </p>
      </details>
    </main>
  );
}
