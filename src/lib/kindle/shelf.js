// Starter shelves double as instant results for familiar titles.
function book(goodreadsId, title, author, year, pages, rating, isbn, description, gutenbergId, format = 'webp') {
  return {
    id: `gr-${goodreadsId}`, cover: `/kindle/${goodreadsId}.${format}`,
    goodreadsId, title, author, year, pages, rating, isbn, description, gutenbergId
  };
}

export const books = [
  book("56732449", "The Love Hypothesis", "Ali Hazelwood", "2021", "373", "4.08", "9780593336830", "Olive Smith needs her best friend to believe she’s moved on. A kiss with the first man she sees lands her in a pretend relationship with a notoriously demanding professor.", undefined, "jpg"),
  book("25856606", "The Fault in Our Stars", "John Green", "2012", "313", "4.12", "9781101569184", "Hazel meets Augustus at a cancer support group. A shared love of a novel with an unfinished ending sends them to Amsterdam in search of the author.", undefined, "jpg"),
  book("52578297", "The Midnight Library", "Matt Haig", "2020", "288", "3.97", "9780525559474", "In a library between life and death, Nora Seed can open a book and step into any of the lives she might have lived. Each choice brings her closer to understanding what she wants from her own."),
  book("198902277", "The Wedding People", "Alison Espach", "2024", "367", "4.05", "9781250899576", "Phoebe arrives alone at a grand hotel in Newport, Rhode Island. She’s the only guest who isn’t there for a wedding, but a chance meeting with the bride pulls her into the festivities."),
  book("199698485", "The God of the Woods", "Liz Moore", "2024", "562", "4.08", "9780593418918", "A teenager goes missing from her family’s summer camp in the Adirondacks. Fourteen years earlier, her brother disappeared from the same place."),
  book("208931300", "Intermezzo", "Sally Rooney", "2024", "464", "3.78", "9780374602635", "In the months after their father dies, two brothers in Dublin find themselves taking unexpected risks in love and questioning what they owe one another."),
  book("58733693", "Remarkably Bright Creatures", "Shelby Van Pelt", "2022", "360", "4.35", "9780063204157", "A widow who cleans an aquarium at night strikes up an unlikely friendship with a giant Pacific octopus. He knows something about her son’s disappearance that she has spent decades trying to understand."),
  book("127305853", "The Women", "Kristin Hannah", "2024", "471", "4.58", "9781250178633", "Frankie McGrath leaves California to serve as an Army nurse in Vietnam. When she comes home, she has to fight to be seen as one of the people who served."),
  book("58784475", "Tomorrow, and Tomorrow, and Tomorrow", "Gabrielle Zevin", "2022", "399", "4.10", "9780593321201", "Two childhood friends reunite in college and design a video game together. Their creative partnership will shape the next thirty years of their lives."),
  book("32620332", "The Seven Husbands of Evelyn Hugo", "Taylor Jenkins Reid", "2017", "389", "4.39", "9781501161933", "A reclusive Hollywood icon chooses an unknown journalist to tell the story of her rise to fame, her seven marriages and the love she kept secret."),
  book("54493401", "Project Hail Mary", "Andy Weir", "2021", "476", "4.51", "9780593135204", "A science teacher wakes up alone on a spacecraft light-years from Earth. Before he can save his planet, he has to remember why he left."),
  book("194802722", "Funny Story", "Emily Henry", "2024", "395", "4.17", "9780593441282", "When Daphne’s fiancé leaves her for his childhood best friend, she moves in with the one person who understands exactly how she feels."),
  book("13623848", "The Song of Achilles", "Madeline Miller", "2011", "408", "4.30", "9780062060624", "Patroclus, an exiled prince, tells the story of his life with Achilles, from their youth in the court of Peleus to the siege of Troy."),
  book("40097951", "The Silent Patient", "Alex Michaelides", "2019", "336", "4.16", "9781250301697", "A celebrated painter stops speaking after her husband is killed. A psychotherapist becomes determined to learn what happened that evening."),
  book("129915654", "Pride and Prejudice", "Jane Austen", "1813", "400", "4.30", "9780141439518", "Elizabeth Bennet has little patience for the proud Mr. Darcy. As their paths cross in the drawing rooms and country houses of Regency England, each must reconsider a first impression.", "1342"),
  book("41733839", "The Great Gatsby", "F. Scott Fitzgerald", "1925", "180", "3.92", "9780743273565", "On Long Island in the summer of 1922, Nick Carraway meets a mysterious neighbor who throws magnificent parties in hopes of seeing one particular guest.", "64317"),
  book("1934", "Little Women", "Louisa May Alcott", "1868", "449", "4.18", "9780147514011", "Meg, Jo, Beth and Amy March grow up in New England during the Civil War, sharing stories, small adventures and very different dreams for the future.", "514"),
  book("489732", "The Picture of Dorian Gray", "Oscar Wilde", "1890", "253", "4.13", "9780141439570", "A young man wishes that his portrait could grow old in his place. While his face stays untouched by time, the hidden canvas begins to record every choice he makes.", "174"),
  book("8127", "Anne of Green Gables", "L.M. Montgomery", "1908", "320", "4.33", "9780553213133", "A brother and sister on Prince Edward Island send for an orphan boy to help on their farm. Instead they meet Anne Shirley, a spirited girl with a remarkable imagination.", "45"),
  book("10210", "Jane Eyre", "Charlotte Brontë", "1847", "532", "4.16", "9780141441146", "After a lonely childhood, Jane takes a position as governess at Thornfield Hall. Her growing closeness to its owner is tested by a secret hidden inside the house.", "1260"),
  book("35031085", "Frankenstein", "Mary Wollstonecraft Shelley", "1818", "260", "3.93", "9780141439471", "Victor Frankenstein brings a creature to life and abandons it. Rejected by the people he longs to know, the creature sets out to find his maker.", "84"),
  book("2998", "The Secret Garden", "Frances Hodgson Burnett", "1911", "331", "4.17", "9780141321066", "Sent to live with her uncle on the Yorkshire moors, Mary Lennox discovers a locked garden, a hidden key and the possibility of friendship.", "113"),
  book("32929156", "Wuthering Heights", "Emily Brontë", "1847", "359", "3.89", "9780141439556", "On the windswept Yorkshire moors, Catherine Earnshaw and Heathcliff form a bond whose consequences reach across two generations.", "768"),
  book("3087", "A Room with a View", "E.M. Forster", "1908", "119", "3.89", "9780141183299", "A mix-up over hotel rooms in Florence brings Lucy Honeychurch into the company of a young man who unsettles her careful plans for the future.", "2641"),
  book("17245", "Dracula", "Bram Stoker", "1897", "488", "4.03", "9780141439846", "A young solicitor journeys to a castle in Transylvania. His journal and the letters of his friends reveal the growing reach of the mysterious Count Dracula.", "345"),
];

// Verified edition identifiers are metadata only. They never grant file access.
export const kindleEditions = [
  {
    id: 'gr-40121378', goodreadsId: '40121378', title: 'Atomic Habits', author: 'James Clear',
    year: '2018', pages: '320', isbn: '9780735211308', kindleAsin: 'B07D23CFGR',
    cover: 'https://images.penguinrandomhouse.com/cover/700jpg/9780735211308',
    description: 'James Clear explores how small daily choices add up, and how to make a habit easier to start and easier to keep.'
  },
  {
    id: 'gr-55145261', goodreadsId: '55145261', title: 'The Anthropocene Reviewed', author: 'John Green',
    year: '2021', pages: '304', isbn: '9780525555223', kindleAsin: 'B08GJVLGGX',
    cover: 'https://images.penguinrandomhouse.com/cover/700jpg/9780525555223',
    description: 'John Green reviews the human world on a five-star scale, from sunsets and Canada geese to the little things that helped him through difficult times.'
  },
  {
    id: 'gr-220389458', goodreadsId: '220389458', title: 'Cruel Winter with You', author: 'Ali Hazelwood',
    year: '2024', pages: '72', isbn: '9781662528392', kindleAsin: 'B0D9KNVB11',
    cover: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1728852405i/220389458.jpg'
  },
  {
    id: 'gr-240581511', goodreadsId: '240581511', title: 'Hot for Slayer', author: 'Ali Hazelwood',
    year: '2025', pages: '94', isbn: '9781662528408', kindleAsin: 'B0F8NVX5QV',
    cover: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1756061884i/240581511.jpg'
  }
];
