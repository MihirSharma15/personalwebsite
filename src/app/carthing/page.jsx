import PhotoForm from './PhotoForm';
import './carthing.css';

export const metadata = {
  title: 'Photo Drop',
  description: 'Send a one-time photo and note to my Spotify Car Thing.',
};

function Story() {
  return (
    <div className="drop-story-copy">
      <p>
        I bought a Spotify Car Thing back in 2024, right before Spotify bricked them all. I figured I’d hack
        it. And then, for a very long time, I didn’t.
      </p>
      <p>
        A friend of mine has one of those digital picture frames that cost like $200. I saw it recently and
        realized I already owned a perfectly good little screen with nothing to do.
      </p>
      <p>
        So I finally hacked it and turned it into my own photo album. It cycles through my pictures, and for
        twelve seconds, you can slip one of yours in between two of mine.
      </p>
      <p>I can’t guarantee I’ll see it, but if you want to leave me a little message, you totally can.</p>
    </div>
  );
}

export default function CarThingPage() {
  return (
    <main className="photo-drop">
      <PhotoForm story={<Story />}>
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
