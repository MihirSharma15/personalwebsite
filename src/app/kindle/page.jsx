import { connection } from 'next/server';
import { freeFiction } from '@/lib/kindle/free-books';
import Search from './Search';

export default async function KindlePage() {
  // Render the initial search from this request's URL.
  await connection();
  return <Search fiction={freeFiction} />;
}
