import Section from '@/components/Section';

const section = {
  id: 'home',
  paragraphs: [
    `Hi, I'm Mihir. I grew up in Seattle and attend UNC-Chapel Hill where I study CS & Math. I also spent a summer in Jaipur, India and a semester in Singapore, both of which cultivated my love for travel.`,

    `I've interned at Stripe where I worked on an infrastructure team, and I've also previously interned at Amazon. I'm interested in financial markets, startups, and hard tech. I value resilience, humility.`,

    `In my free time, I enjoy laughing with friends, fitness, making music, and broadening my horizons.`
  ],
  links: {
    Seattle: '/map',
    'UNC-Chapel Hill': 'https://www.unc.edu/',
    'Jaipur, India': 'https://en.wikipedia.org/wiki/Foreign_Language_Area_Studies',
    Stripe: 'https://stripe.com/',
    Amazon: 'https://aws.com/'
  }
};

export default function HomePage() {
  return <Section section={section} />;
}
