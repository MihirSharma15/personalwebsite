import Link from 'next/link';
import Section from '@/components/Section';

export const metadata = { title: 'Blog' };
const section = { id: 'blog', paragraphs: [`TBD`] };

export default function BlogPage() {
  return <>
    <Section section={section} />
    <Link className="blog-carthing" href="/carthing">Photo Drop · Send a photo to my Car Thing</Link>
  </>;
}
