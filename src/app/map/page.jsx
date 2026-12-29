import WorldMap from './WorldMap';
import './map.css';

export const metadata = {
  title: 'Map',
  description: 'The places I’ve lived and the places people visit this site from.'
};

export default function MapPage() {
  return <WorldMap />;
}
