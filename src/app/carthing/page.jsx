import PhotoForm from './PhotoForm';
import './carthing.css';

export const metadata = {
  title: 'Photo Drop',
  description: 'Send a one-time photo and note to my Spotify Car Thing.',
};

// Optional project introduction and photograph supplied by Mihir.
const story = { introduction: '', image: '', alt: '' };

export default function CarThingPage() {
  return (
    <main className="photo-drop">
      <PhotoForm>
        {story.introduction && (
          <article>
            {story.introduction}
            {story.image && <img src={story.image} alt={story.alt} />}
          </article>
        )}
        <h2 id="about-drop">How it works</h2>
        <p>
          Choose a photo and add your name. Your photo can appear once on my Spotify Car Thing for 12 seconds,
          then my album resumes. Anyone nearby can see it. There’s no review or public gallery.
        </p>
        <p>
          Only the newest photo waits for the frame, for up to 24 hours. If someone sends another first, yours
          might never appear. The photo won’t join my album.
        </p>
        <p>
          The site keeps a private display copy without camera or location data. Replaced and expired copies
          are queued for deletion. Cleanup can take extra time. There’s no separate app backup.
        </p>
        <p>
          For removal, <a href="mailto:mihirxsharma15@gmail.com?subject=Photo%20Drop%20removal">email me</a>{' '}
          with your receipt. An offline frame receives removals when it reconnects.
        </p>
      </PhotoForm>
    </main>
  );
}
