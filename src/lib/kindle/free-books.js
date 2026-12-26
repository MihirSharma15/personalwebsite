// Public catalog metadata only. The acquisition URLs stay on the server and
// can only come from this list or the verified Unglue.it metadata feed.
import unglue from '../../data/unglue.json' with { type: 'json' };
import stories from '../../data/giganotosaurus.json' with { type: 'json' };

const authorBooks = [
  {
    id: 'milan-bank-notes', title: 'Bank Notes', author: 'Courtney Milan',
    description: 'A short story about Lady Theresa Worth, her brother and a private army, set after Once Upon a Marquess.',
    url: 'https://www.courtneymilan.com/uploads/Bank-Notes.epub'
  },
  {
    id: 'milan-better-together', title: 'Better Together', author: 'Courtney Milan',
    description: 'A short story about Margaret and Elaine after the events of Unveiled and Unlocked.',
    url: 'https://www.courtneymilan.com/uploads/Better-Together.epub'
  },
  {
    id: 'gr-11517403', goodreadsId: '11517403', title: 'The Great Big Beautiful Tomorrow', author: 'Cory Doctorow',
    year: '2011', cover: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1328742480i/11517403.jpg',
    url: 'https://craphound.com/gbbt/Cory_Doctorow_-_Great_Big_Beautiful_Tomorrow.epub'
  },
  {
    id: 'gr-7241373', goodreadsId: '7241373', title: 'For the Win', author: 'Cory Doctorow',
    year: '2010', cover: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1479692927i/7241373.jpg',
    url: 'https://craphound.com/ftw/Cory_Doctorow_-_For_the_Win.epub'
  },
  {
    id: 'gr-13538762', goodreadsId: '13538762', title: 'The Rapture of the Nerds', author: 'Cory Doctorow',
    year: '2012', cover: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1335124441i/13538762.jpg',
    description: 'A science fiction novel by Cory Doctorow and Charles Stross.',
    url: 'https://craphound.com/rotn/Cory_Doctorow_and_Charles_Stross_-_Rapture_of_the_Nerds.epub'
  }
];

// Only explicitly licensed works, checked against the publisher or author.
// Zombicorns was deposited by Unglue.it and carries the license inside the EPUB.
const archiveBooks = [
  {
    id: 'gr-10268370', goodreadsId: '10268370', title: 'Zombicorns', author: 'John Green',
    year: '2011', cover: '/kindle/10268370.jpg', license: 'CC BY-NC-SA 3.0',
    description: 'In John Green’s charity novella, a teenager in Chicago faces an outbreak that turns people into zombies with a single purpose. They want to grow more corn.',
    path: 'Zombicorns_Green/Zombicorns.epub'
  },
  {
    id: 'gr-233662326', goodreadsId: '233662326', title: 'Whisper in the Woods', author: 'Laika Wallace',
    year: '2022', pages: '270', cover: '/kindle/233662326.jpg', license: 'CC BY-NC-ND 4.0',
    description: 'Ronnie grew up believing he and his mother were the only vampires in the world. When he meets Morgan at summer camp, he begins to suspect the woods hold a secret.',
    epubTitle: 'Whisper in the Woods: Shimmering Lake Summer Camp Book One',
    path: 'whisper-in-the-woods-shimmering-lake-summer-camp-book-one-standard_20250529/whisper-in-the-woods-shimmering-lake-summer-camp-book-one-STANDARD.epub'
  },
  {
    id: 'gr-237304892', goodreadsId: '237304892', title: 'Lured to the Lake', author: 'Laika Wallace',
    year: '2023', pages: '268', cover: '/kindle/237304892.jpg', license: 'CC BY-NC-ND 4.0',
    description: 'Ava and Sid arrive at Shimmering Lake a year after Ronnie and Morgan. As the counselors try to keep camp running, they must decide how much to reveal about Silent Woods.',
    epubTitle: 'Lured to the Lake: Shimmering Lake Summer Camp Book Two',
    path: 'lured-to-the-lake-shimmering-lake-summer-camp-book-two-STANDARD/lured-to-the-lake-shimmering-lake-summer-camp-book-two-STANDARD.epub'
  },
  {
    id: 'gr-234482032', goodreadsId: '234482032', title: 'Love Like This', author: 'Laika Wallace',
    year: '2023', pages: '86', cover: '/kindle/234482032.jpg', license: 'CC BY-NC-ND 4.0',
    description: 'In this novella set after Whisper in the Woods, Morgan, Laurie and Cherry move in together. Living on their own for the first time means learning what it takes to make a home.',
    path: 'love-like-this-standard_20250529/love-like-this-STANDARD.epub'
  },
  {
    id: 'gr-230169790', goodreadsId: '230169790', title: 'Town Ghosts', author: 'Laika Wallace',
    year: '2022', pages: '78', cover: '/kindle/230169790.jpg', license: 'CC BY-NC-ND 4.0',
    description: 'When Marnie’s family leaves downtown Ottawa for tiny Pryeville, she finds herself caught up in a mystery that connects two towns and two ghosts.',
    path: 'town-ghosts-standard_202507/town-ghosts-STANDARD.epub'
  }
];

const details = {
  '7775': {
    goodreadsId: '1268479', cover: '/kindle/1268479.jpg',
    description: 'Two sisters trade places in a political marriage. In a city where magic is measured in Breaths, each must find her own way to prevent a war.'
  },
  '417357': {
    goodreadsId: '21466216', cover: '/kindle/21466216.jpg',
    description: 'Cas Russell can calculate the path of a bullet in a fraction of a second. A rescue mission puts her up against someone who can manipulate minds.'
  }
};

const editions = [
  ...archiveBooks.map(({ path, ...book }) => ({
    ...book, source: 'Internet Archive', url: 'https://archive.org/download/' + path
  })),
  ...authorBooks.map(book => ({ ...book, source: 'Author website' })),
  ...stories.filter(story => /^https:\/\/giganotosaurus\.org\/(wp-content\/uploads|ebooks)\//.test(story.url))
    .map(({ slug, page, ...book }) => ({
      ...book, id: 'gns-' + slug, source: 'GigaNotoSaurus', story: true, publisherPage: page
    })),
  ...unglue.filter(book => /^[a-f0-9]{32}$/.test(book.hash)).map(({ workId, hash, ...book }) => ({
    ...book, ...details[workId], id: 'unglue-' + workId, source: 'Unglue.it', url: 'https://files.unglue.it/ebf/' + hash + '.epub'
  }))
];

const normalize = value => value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const key = book => normalize(book.title) + '|' + normalize(book.author);
const byWork = new Map(editions.map(book => [key(book), book]));

export const freeBooks = editions.map(({ url, source, epubTitle, ...metadata }) => ({ ...metadata, free: true }));
const featured = [
  'gr-10268370', 'gr-233662326', 'unglue-7775', 'gns-knots-of-red-and-black',
  'gr-234482032', 'unglue-417357', 'unglue-137642'
];
export const freeFiction = [
  ...featured.map(id => freeBooks.find(book => book.id === id)).filter(Boolean),
  ...freeBooks.filter(book => (book.license || book.story) && book.cover && !featured.includes(book.id))
];

export function freeEdition(book) {
  return byWork.get(key(book));
}
