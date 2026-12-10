export const services = [
  {
    number: '01',
    title: 'High-definition LED screens',
    description: 'High-definition visual displays for stages, presentations and events.',
    image: 'high-definition-led-screens.jpg',
    alt: 'LED screen installation',
  },
  {
    number: '02',
    title: 'Fireworks & pyrotechnics',
    description: 'Fireworks and pyrotechnic effects designed around the event.',
    image: 'fireworks-pyrotechnics.jpg',
    alt: 'Fireworks illuminating an event',
  },
  {
    number: '03',
    title: 'Marquee & tent hire',
    description: 'Flexible covered spaces for outdoor gatherings and celebrations.',
    image: 'marquee-tent-hire.png',
    alt: 'Marquee prepared for an event',
  },
  {
    number: '04',
    title: 'Projection mapping',
    description: 'Architectural visuals that transform the way a space is experienced.',
    image: 'projection-mapping.jpg',
    alt: 'Projection mapping across a building facade',
  },
  {
    number: '05',
    title: 'Visual effects',
    description: 'Visual effects that add atmosphere and impact to live experiences.',
    image: 'visual-effects.jpg',
    alt: 'Visual effects at an event',
  },
]

export const projects = [
  {
    category: 'stage',
    type: 'Stage & AV',
    title: 'Live stage production',
    image: 'international-concert-stage.jpg',
    alt: 'Concert stage with lighting and large screens',
  },
  {
    category: 'projection',
    type: 'Projection',
    title: 'Architectural projection',
    image: 'building-light-art-show.jpg',
    alt: 'Building illuminated with projected visuals',
  },
  {
    category: 'pyrotechnics',
    type: 'Pyrotechnics',
    title: 'Fireworks display',
    image: 'stadium-fireworks-display.jpg',
    alt: 'Fireworks display above a stadium',
  },
  {
    category: 'corporate',
    type: 'Corporate',
    title: 'Conference production',
    image: 'corporate-keynote-event.jpg',
    alt: 'Corporate keynote stage',
  },
  {
    category: 'effects',
    type: 'Visual effects',
    title: 'Indoor effects',
    image: 'indoor-pyro-show.jpg',
    alt: 'Indoor pyrotechnic effects at a live event',
  },
  {
    category: 'venues',
    type: 'Venues',
    title: 'Gala tent',
    image: 'luxury-gala-tent.webp',
    alt: 'Gala event inside a marquee',
  },
  {
    category: 'effects',
    type: 'Visual effects',
    title: 'Product launch visuals',
    image: 'product-launch-vfx.jpg',
    alt: 'Visual effects at a product launch',
  },
  {
    category: 'venues',
    type: 'Live events',
    title: 'Festival production',
    image: 'stadium-festival-night.jpg',
    alt: 'Night-time festival stage and audience',
  },
]

export const clients = [
  { name: 'ABSA', image: 'absa-logo.png' },
  { name: 'Airtel', image: 'airtel-logo.png' },
  { name: 'Air Tanzania', image: 'air-tanzania-logo.png' },
  { name: 'Azam', image: 'azam-logo.png' },
  { name: 'Bacardi', image: 'bacardi-logo.png' },
  { name: 'Budweiser', image: 'budweiser-logo.png' },
  { name: 'Castle Lite', image: 'castle-lite-logo.png' },
  { name: 'CAT', image: 'cat-logo.png' },
  { name: 'CCM', image: 'ccm-logo.png' },
  { name: 'Coca-Cola', image: 'coca-cola-logo.png' },
  { name: 'CRDB', image: 'crdb-logo.png' },
  { name: 'DSTV', image: 'dstv-logo.png' },
  { name: 'DTB', image: 'dtb-logo.png' },
  { name: 'Hennessy', image: 'hennessy-logo.png' },
  { name: 'Johnnie Walker', image: 'johnnie-walker-logo.png' },
  { name: 'Kili International Marathon', image: 'kili-international-marathon-logo.png' },
  { name: 'Mercedes-Benz', image: 'mercedes-benz-logo.png' },
  { name: 'Moët & Chandon', image: 'moet-chandon-logo.png' },
  { name: 'NMB', image: 'nmb-logo.png' },
  { name: 'NMB Bank', image: 'nmb-white-logo.png' },
  { name: 'Pepsi', image: 'pepsi-logo.png' },
  { name: 'SADC', image: 'sadc-logo.png' },
  { name: 'Smile', image: 'smile-logo.png' },
  { name: 'Stanbic', image: 'stanbic-logo.png' },
  { name: 'Standard Chartered', image: 'standard-chartered-logo.png' },
  { name: 'TED', image: 'ted-logo.png' },
  { name: 'TTCL', image: 'ttcl-logo.png' },
  { name: 'United Nations Tanzania', image: 'united-nations-tanzania-logo.png' },
  { name: 'Vodacom', image: 'vodacom-logo.png' },
  { name: 'Wasafi Media', image: 'wasafi-media-logo.png' },
  { name: 'Yas', image: 'yas-logo.png' },
]

export const contentTypes = ['services', 'projects', 'posts', 'testimonials', 'clients']

export function slugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
