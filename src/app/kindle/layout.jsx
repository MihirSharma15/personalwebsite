import '@fontsource-variable/source-serif-4/standard.css';
import '@fontsource-variable/source-serif-4/standard-italic.css';
import '@fontsource-variable/nunito-sans';
import './kindle.css';
import Library from './Library';

export const viewport = { viewportFit: 'cover' };

export const metadata = {
  title: { absolute: 'JijaReads · Welcome back, Prayushi' },
  description: 'Find a book, save it for later or send it to your Kindle.',
  robots: { index: false, follow: false }
};

export default function KindleLayout({ children }) {
  return <Library>{children}</Library>;
}
