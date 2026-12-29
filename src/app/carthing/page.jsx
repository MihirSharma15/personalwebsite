import PhotoForm from './PhotoForm';
import './carthing.css';

const title = 'Picture Frame';
const description = 'Send a photo and a note to my Spotify Car Thing for a day.';
const icon = '/picture-frame-icon.png';
const image = {
  url: 'https://mihirsharma.dev/picture-frame.png',
  alt: 'A wooden picture frame holding a painting of a red-roofed cottage in the hills',
};

export const metadata = {
  title,
  description,
  icons: { icon, apple: icon },
  openGraph: {
    title,
    description,
    url: 'https://mihirsharma.dev/carthing',
    type: 'website',
    images: [{ ...image, width: 800, height: 800, type: 'image/png' }],
  },
  twitter: { card: 'summary', title, description, images: [image] },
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
        So I finally hacked it and turned it into my own photo album. Now you can slip one of your pictures
        in between mine for a day.
      </p>
      <p>I can’t guarantee I’ll see it, but if you want to leave me a little message, you totally can.</p>
    </div>
  );
}

export default function CarThingPage() {
  return (
    <main className="photo-drop">
      <PhotoForm story={<Story />}>
        <p>
          Choose a photo, add your name and leave a note if you like. Anyone near my frame can see them.
          There’s no review or public gallery.
        </p>
        <p>
          Each photo gets its turn, even when several arrive together. It stays on screen for two minutes
          unless I skip it. I can swipe back to it, and it can come up again in the slideshow for 24 hours
          after it reaches the frame. It won’t join my permanent album.
        </p>
        <p>
          If the frame is offline, your photo can wait up to 24 hours for delivery. The site strips camera
          and location data and keeps a private copy for delivery. It’s scheduled for deletion after a day.
          Cleanup can take longer. There’s no separate app backup.
        </p>
        <p>
          For removal,{' '}
          <a href="mailto:mihirxsharma15@gmail.com?subject=Picture%20Frame%20photo%20removal">email me</a>{' '}
          with your receipt. An offline frame receives removals when it reconnects.
        </p>
      </PhotoForm>
    </main>
  );
}
