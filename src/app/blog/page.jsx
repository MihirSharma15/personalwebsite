import Link from 'next/link';
import Section from '@/components/Section';

export const metadata = { title: 'Blog' };
const section = { id: 'blog', paragraphs: [`TBD`] };

export default function BlogPage() {
  return <>
    <Section section={section} />
    <Link className="blog-carthing" href="/carthing">
      <img src="/picture-frame-icon.png" width="64" height="64" alt="" />
      <span>
        <span className="blog-carthing-title">Picture Frame</span>
        Send a photo to my Car Thing
      </span>
    </Link>
  </>;
}
