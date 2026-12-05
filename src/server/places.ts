import { GoogleGenAI } from '@google/genai';
import { POPULAR_INDIAN_PLACES } from '../data/indianPlaces.ts';
import type { PlaceSuggestion, ExploreDestination } from '../types.ts';

function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.CUSTOM_GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Common Indian city/place aliases so typing "madras", "bangalore", "cochin", etc. matches seamlessly
const PLACE_ALIASES: Record<string, string[]> = {
  madras: ['chennai'],
  chennai: ['madras'],
  bangalore: ['bengaluru'],
  bengaluru: ['bangalore'],
  cochin: ['kochi', 'ernakulam'],
  kochi: ['cochin', 'ernakulam'],
  ernakulam: ['kochi', 'cochin'],
  trivandrum: ['thiruvananthapuram'],
  thiruvananthapuram: ['trivandrum'],
  bombay: ['mumbai'],
  mumbai: ['bombay'],
  calcutta: ['kolkata'],
  kolkata: ['calcutta'],
  mysore: ['mysuru'],
  mysuru: ['mysore'],
  gurgaon: ['gurugram'],
  gurugram: ['gurgaon'],
  pondicherry: ['puducherry'],
  puducherry: ['pondicherry'],
  benares: ['varanasi'],
  kashi: ['varanasi'],
  thripunithura: ['tripunithura'],
  tripunithura: ['thripunithura'],
};

const photonCache = new Map<string, { items: PlaceSuggestion[]; expiresAt: number }>();

function expandQueryVariants(qLower: string): string[] {
  const variants = [qLower];
  for (const [alias, targets] of Object.entries(PLACE_ALIASES)) {
    if (qLower.includes(alias)) {
      for (const t of targets) {
        variants.push(qLower.replace(alias, t));
      }
    }
  }
  return Array.from(new Set(variants));
}

export function matchLocalIndianPlaces(query: string, limit: number = 7): PlaceSuggestion[] {
  const qLower = (query || '').trim().toLowerCase();
  if (!qLower) return [];

  const variants = expandQueryVariants(qLower);

  const scored: { place: PlaceSuggestion; score: number }[] = [];

  for (const place of POPULAR_INDIAN_PLACES) {
    const p = place.primary.toLowerCase();
    const s = place.secondary.toLowerCase();
    const c = (place.city || '').toLowerCase();
    const st = (place.state || '').toLowerCase();
    const combined = `${p} ${s} ${c} ${st}`;

    let bestScore = 0;

    for (const variant of variants) {
      if (p === variant || c === variant) {
        bestScore = Math.max(bestScore, 100);
      } else if (p.startsWith(variant) || c.startsWith(variant)) {
        bestScore = Math.max(bestScore, 85);
      } else if (p.includes(variant)) {
        bestScore = Math.max(bestScore, 70);
      } else if (c.includes(variant) || s.includes(variant) || st.includes(variant)) {
        bestScore = Math.max(bestScore, 50);
      } else {
        const tokens = variant.split(/\s+/).filter((t) => t.length >= 2);
        if (tokens.length > 1 && tokens.every((t) => combined.includes(t))) {
          bestScore = Math.max(bestScore, 60);
        }
      }
    }

    if (bestScore > 0) {
      scored.push({ place, score: bestScore });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.place);
}

function mapPhotonType(props: any): {
  type: PlaceSuggestion['type'];
  categoryLabel: string;
} {
  const osmKey = String(props?.osm_key || '').toLowerCase();
  const osmValue = String(props?.osm_value || '').toLowerCase();
  const typeStr = String(props?.type || '').toLowerCase();
  const nameLower = String(props?.name || '').toLowerCase();

  if (osmKey === 'aeroway' || osmValue.includes('aerodrome') || nameLower.includes('airport')) {
    return { type: 'airport', categoryLabel: 'Airport' };
  }
  if (
    osmValue === 'subway' ||
    osmValue === 'tram_stop' ||
    nameLower.includes('metro') ||
    nameLower.includes('water metro')
  ) {
    return { type: 'transit', categoryLabel: 'Metro & Transit' };
  }
  if (
    osmKey === 'railway' ||
    osmValue === 'station' ||
    osmValue === 'halt' ||
    nameLower.includes('railway') ||
    nameLower.includes('junction')
  ) {
    return { type: 'station', categoryLabel: 'Railway Station' };
  }
  if (
    osmValue === 'bus_station' ||
    osmValue === 'ferry_terminal' ||
    osmKey === 'public_transport' ||
    nameLower.includes('bus') ||
    nameLower.includes('mobility hub')
  ) {
    return { type: 'transit', categoryLabel: 'Transit Hub' };
  }
  if (
    nameLower.includes('infopark') ||
    nameLower.includes('tech park') ||
    nameLower.includes('it park') ||
    nameLower.includes('cyber') ||
    osmValue === 'commercial' ||
    osmValue === 'industrial'
  ) {
    return { type: 'tech_park', categoryLabel: 'Tech & Business Hub' };
  }
  if (
    osmKey === 'shop' ||
    osmValue === 'mall' ||
    osmValue === 'marketplace' ||
    nameLower.includes('mall') ||
    nameLower.includes('market')
  ) {
    return { type: 'commercial', categoryLabel: 'Commercial Hub' };
  }
  if (
    osmKey === 'tourism' ||
    osmKey === 'historic' ||
    osmKey === 'leisure' ||
    osmValue === 'park' ||
    osmValue === 'monument'
  ) {
    return { type: 'landmark', categoryLabel: 'Landmark & Park' };
  }
  if (typeStr === 'city' || typeStr === 'town' || osmValue === 'city' || osmValue === 'town') {
    return { type: 'locality', categoryLabel: 'City / Town' };
  }
  return { type: 'locality', categoryLabel: 'Location in India' };
}

async function fetchPhotonSuggestions(query: string): Promise<PlaceSuggestion[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];

  const cacheKey = clean.toLowerCase();
  const cached = photonCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.items;
  }

  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(clean)}&lat=20.5937&lon=78.9629&limit=6`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'UniGo-Sustainable-Transit/1.0',
      },
      signal: AbortSignal.timeout(3500),
    });

    if (!response.ok) return [];

    const data: any = await response.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    if (features.length === 0) return [];

    // Prioritize Indian locations first while keeping valid matches
    const indianFeatures = features.filter(
      (f: any) =>
        f?.properties?.countrycode === 'IN' ||
        String(f?.properties?.country || '').toLowerCase() === 'india'
    );
    const chosenFeatures = indianFeatures.length > 0 ? indianFeatures : features;

    const results: PlaceSuggestion[] = [];
    for (let i = 0; i < chosenFeatures.length; i++) {
      const p = chosenFeatures[i]?.properties || {};
      const primary = String(p.name || p.city || p.district || p.state || '').trim();
      if (!primary) continue;

      const city = String(p.city || p.town || p.village || p.district || p.county || '').trim();
      const state = String(p.state || '').trim();
      const secondaryParts = [
        p.street,
        p.district && p.district !== primary ? p.district : undefined,
        city && city !== primary ? city : undefined,
        state && state !== primary ? state : undefined,
        p.postcode,
        p.country,
      ].filter(Boolean);

      const secondary =
        secondaryParts.length > 0 ? secondaryParts.join(', ') : `${state || 'India'}`;

      const mapped = mapPhotonType(p);

      results.push({
        id: `photon-${p.osm_id || i}-${Date.now()}`,
        primary,
        secondary,
        type: mapped.type,
        categoryLabel: mapped.categoryLabel,
        city: city || (mapped.categoryLabel === 'City / Town' ? primary : undefined),
        state: state || undefined,
      });
    }

    photonCache.set(cacheKey, {
      items: results,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
    return results;
  } catch {
    return [];
  }
}

export async function getPlaceSuggestions(query: string): Promise<PlaceSuggestion[]> {
  const q = (query || '').trim();
  if (!q) {
    return [];
  }

  // 1. Instant local search against verified Indian transit & landmark dictionary
  const localMatches = matchLocalIndianPlaces(q, 6);

  // If fewer than 2 characters, return immediate local matches only
  if (q.length < 2) {
    return localMatches;
  }

  // 2. Query free OpenStreetMap Photon API (no paid key needed)
  const photonMatches = await fetchPhotonSuggestions(q);

  // 3. Merge local dictionary matches + Photon results cleanly (deduped by primary + city)
  const combined: PlaceSuggestion[] = [...localMatches];
  const seen = new Set(
    localMatches.map((m) => `${m.primary.toLowerCase()}|${(m.city || '').toLowerCase()}`)
  );

  for (const item of photonMatches) {
    const key = `${item.primary.toLowerCase()}|${(item.city || '').toLowerCase()}`;
    const primaryOnly = item.primary.toLowerCase();
    const alreadyHasSimilar = combined.some(
      (existing) =>
        existing.primary.toLowerCase() === primaryOnly ||
        existing.primary.toLowerCase().startsWith(primaryOnly + ' (')
    );
    if (!seen.has(key) && !alreadyHasSimilar) {
      seen.add(key);
      combined.push(item);
    }
  }

  return combined.slice(0, 7);
}

// Curated verified eco-friendly destinations across India
export const CURATED_EXPLORE_DATABASE: ExploreDestination[] = [
  // Delhi
  {
    id: 'exp-del-1',
    name: 'India Gate & Kartavya Path',
    city: 'New Delhi',
    state: 'Delhi',
    category: 'National Heritage & Cultural Vista',
    description:
      'Iconic ceremonial boulevard with sprawling tree-lined green lawns, pedestrian plazas, and integrated public bicycle share stations.',
    highlightTransit: 'Central Secretariat Metro (Yellow/Violet) + 400m tree-lined walk',
    sampleFrom: 'Connaught Place, Delhi',
    co2SavingsPreview: '2.1 kg CO₂ saved',
    tags: ['Metro Direct', 'Cycle Docks', 'Zero Emission Zone'],
  },
  {
    id: 'exp-del-2',
    name: 'Qutub Minar & Mehrauli Archaeological Park',
    city: 'New Delhi',
    state: 'Delhi',
    category: 'UNESCO World Heritage',
    description:
      'Historic 73m minaret surrounded by expansive heritage forest reserves, easily reached via electric feeder rickshaws and metro.',
    highlightTransit: 'Qutub Minar Metro Station (Yellow Line) + Electric Feeder Auto',
    sampleFrom: 'Hauz Khas, Delhi',
    co2SavingsPreview: '1.9 kg CO₂ saved',
    tags: ['Yellow Line', 'E-Rickshaw Feeder', 'Heritage Park'],
  },
  {
    id: 'exp-del-3',
    name: 'Humayun’s Tomb & Sunder Nursery',
    city: 'New Delhi',
    state: 'Delhi',
    category: 'Botanical Heritage & Mughal Gardens',
    description:
      '90-acre heritage ecological park with 300+ tree species, restored waterworks, and bird habitat accessible via Pink Line metro.',
    highlightTransit: 'JLN Stadium Metro (Violet Line) or Hazrat Nizamuddin (Pink Line)',
    sampleFrom: 'Central Secretariat, Delhi',
    co2SavingsPreview: '2.4 kg CO₂ saved',
    tags: ['Ecological Park', 'Violet Line', 'Heritage Corridor'],
  },

  // Bengaluru
  {
    id: 'exp-blr-1',
    name: 'Cubbon Park & Vidhana Soudha',
    city: 'Bengaluru',
    state: 'Karnataka',
    category: 'Botanical Green Heart',
    description:
      '300 acres of lush botanical canopy in the heart of Bengaluru, connected directly at the station exit with zero fossil traffic on weekends.',
    highlightTransit: 'Cubbon Park Metro Station (Namma Metro Purple Line Exit A)',
    sampleFrom: 'Indiranagar, Bengaluru',
    co2SavingsPreview: '2.8 kg CO₂ saved',
    tags: ['Purple Line Metro', 'SmartBike Share', 'Pedestrian Haven'],
  },
  {
    id: 'exp-blr-2',
    name: 'Lalbagh Botanical Garden & Glass House',
    city: 'Bengaluru',
    state: 'Karnataka',
    category: 'Historic Botanical Sanctuary',
    description:
      '240 acres of century-old flora and iconic glass pavilion, directly linked to Namma Metro Green Line with shaded pedestrian gates.',
    highlightTransit: 'Lalbagh Metro Station (Namma Metro Green Line)',
    sampleFrom: 'Majestic Bus Stand, Bengaluru',
    co2SavingsPreview: '2.5 kg CO₂ saved',
    tags: ['Green Line Metro', 'Botanical Trail', 'Electric Shuttle'],
  },
  {
    id: 'exp-blr-3',
    name: 'Bannerghatta Biological & Butterfly Park',
    city: 'Bengaluru',
    state: 'Karnataka',
    category: 'Wildlife & Eco Reserve',
    description:
      'Protected forested reserve south of Bengaluru with butterfly conservatory and zero-emission electric safari coaches.',
    highlightTransit: 'BMTC Electric Bus 365 / 365J from Majestic & Jayadeva Metro',
    sampleFrom: 'Koramangala, Bengaluru',
    co2SavingsPreview: '4.1 kg CO₂ saved',
    tags: ['BMTC Electric Bus', 'Nature Reserve', 'EV Safari'],
  },

  // Mumbai
  {
    id: 'exp-mum-1',
    name: 'Marine Drive & Chhatrapati Shivaji Terminus',
    city: 'Mumbai',
    state: 'Maharashtra',
    category: 'Coastal Promenade & World Heritage',
    description:
      'The Queen’s Necklace waterfront promenade and Victorian Gothic railway terminus with high-frequency electrified local EMU train connectivity.',
    highlightTransit: 'Churchgate Western EMU / CSMT Central Terminal',
    sampleFrom: 'Andheri, Mumbai',
    co2SavingsPreview: '4.5 kg CO₂ saved',
    tags: ['Suburban Electric Rail', 'Coastal Promenade', 'Electric AC Bus'],
  },
  {
    id: 'exp-mum-2',
    name: 'Sanjay Gandhi National Park & Kanheri Caves',
    city: 'Mumbai',
    state: 'Maharashtra',
    category: 'Protected Urban Forest & Ancient Caves',
    description:
      'Sprawling urban wilderness with 2000-year-old Buddhist rock caves, accessed via Western Line suburban train and clean EV park shuttles.',
    highlightTransit: 'Borivali Railway Station (Western Line) + BEST Electric AC Bus 298',
    sampleFrom: 'Dadar, Mumbai',
    co2SavingsPreview: '5.6 kg CO₂ saved',
    tags: ['Suburban Rail', 'EV Park Safari', 'Nature Corridor'],
  },

  // Kolkata
  {
    id: 'exp-kol-1',
    name: 'Howrah Bridge & Victoria Memorial',
    city: 'Kolkata',
    state: 'West Bengal',
    category: 'Iconic Riverfront & Classical Grandeur',
    description:
      'Historic riverfront vistas accessible via the underwater Green Line metro beneath the Hooghly River and historic electric trams.',
    highlightTransit: 'Howrah underwater Metro (Green Line) / Esplanade interchange',
    sampleFrom: 'Salt Lake Sector V, Kolkata',
    co2SavingsPreview: '3.4 kg CO₂ saved',
    tags: ['Underwater Metro', 'Electric Tram', 'Hooghly River Ferry'],
  },
  {
    id: 'exp-kol-2',
    name: 'Eco Tourism Park (Prakriti Tirtha)',
    city: 'Kolkata',
    state: 'West Bengal',
    category: 'Urban Ecological Park',
    description:
      '480-acre urban park around a natural lake in New Town featuring solar e-carts, cycling loops, and butterfly gardens.',
    highlightTransit: 'WBTC Electric AC Bus from Salt Lake Sector V / New Town',
    sampleFrom: 'Park Street, Kolkata',
    co2SavingsPreview: '3.2 kg CO₂ saved',
    tags: ['Electric Bus', 'Cycle Loops', 'Zero Emission Park'],
  },

  // Hyderabad
  {
    id: 'exp-hyd-1',
    name: 'Charminar & Golconda Fort',
    city: 'Hyderabad',
    state: 'Telangana',
    category: 'Medieval Architecture & Bazaars',
    description:
      'Historic 16th-century monument and stone fortress reached by Hyderabad Metro followed by zero-emission TSRTC electric city buses.',
    highlightTransit: 'MGBS Interchange Metro Station + TSRTC Pushpak Electric Bus',
    sampleFrom: 'Hitec City, Hyderabad',
    co2SavingsPreview: '4.1 kg CO₂ saved',
    tags: ['Green Line Metro', 'Electric City Bus', 'Heritage Corridor'],
  },
  {
    id: 'exp-hyd-2',
    name: 'Hussain Sagar Lake & Necklace Road',
    city: 'Hyderabad',
    state: 'Telangana',
    category: 'Urban Waterfront & Park',
    description:
      'Heart-shaped lakefront promenade surrounded by Lumbini Park and Sanjeevaiah Park, connected directly to Metro stations and cycle tracks.',
    highlightTransit: 'Khairatabad or Necklace Road MMTS / Hyderabad Metro Red Line',
    sampleFrom: 'Secunderabad, Hyderabad',
    co2SavingsPreview: '2.7 kg CO₂ saved',
    tags: ['Metro Direct', 'MMTS Rail', 'Waterfront Cycle Path'],
  },

  // Ahmedabad
  {
    id: 'exp-ahd-1',
    name: 'Sabarmati Riverfront Promenade',
    city: 'Ahmedabad',
    state: 'Gujarat',
    category: 'Sustainable Riverfront Park',
    description:
      '11.5 km of landscaped active transit corridors with dedicated cycling tracks, electric ferries, and Ahmedabad Metro/BRTS stations.',
    highlightTransit: 'Old High Court Metro Interchange / Sabarmati Riverfront Walk',
    sampleFrom: 'SG Highway, Ahmedabad',
    co2SavingsPreview: '2.6 kg CO₂ saved',
    tags: ['Ahmedabad Metro', 'Riverfront Bike Track', 'Janmarg BRTS'],
  },

  // Jaipur
  {
    id: 'exp-jai-1',
    name: 'Amer Fort & Maota Lake Vista',
    city: 'Jaipur',
    state: 'Rajasthan',
    category: 'UNESCO Hilltop Fort',
    description:
      'Magnificent 16th-century red sandstone fortress overlooking reflective Maota Lake, connected via low-floor electric AC city buses.',
    highlightTransit: 'Jaipur Metro to Badi Chaupar + AC Electric Bus Route 5 / E-Rickshaw',
    sampleFrom: 'Jaipur Junction Railway Station',
    co2SavingsPreview: '3.8 kg CO₂ saved',
    tags: ['Pink Line Metro', 'Electric City Bus', 'Heritage Shuttle'],
  },
  {
    id: 'exp-jai-2',
    name: 'Hawa Mahal & City Palace Precinct',
    city: 'Jaipur',
    state: 'Rajasthan',
    category: 'Royal Architecture & Walled City',
    description:
      'Pink honeycomb facade and royal palace courtyards in the UNESCO World Heritage walled city, completely walkable with electric feeder autos.',
    highlightTransit: 'Badi Chaupar Metro Station (Pink Line Exit 2 - 200m walk)',
    sampleFrom: 'Sindhi Camp Bus Stand, Jaipur',
    co2SavingsPreview: '2.2 kg CO₂ saved',
    tags: ['Metro Direct', 'Pedestrian Heritage Zone', 'E-Rickshaw Feeder'],
  },

  // Kochi / Kerala
  {
    id: 'exp-koc-1',
    name: 'Fort Kochi Beach & Chinese Fishing Nets',
    city: 'Kochi',
    state: 'Kerala',
    category: 'Colonial Heritage & Coastal Estuary',
    description:
      'Historic maritime enclave with iconic cantilevered fishing nets, reached via the world’s first integrated zero-emission Water Metro electric hybrid ferries.',
    highlightTransit: 'Kochi Water Metro from High Court Jetty to Fort Kochi',
    sampleFrom: 'Ernakulam Junction, Kochi',
    co2SavingsPreview: '4.2 kg CO₂ saved',
    tags: ['Electric Water Metro', 'Solar Ferry', 'Coastal Walkway'],
  },
  {
    id: 'exp-koc-2',
    name: 'Marine Drive Promenade & Subhash Bose Park',
    city: 'Kochi',
    state: 'Kerala',
    category: 'Scenic Backwater Walkway',
    description:
      'Breezy backwater promenade featuring Rainbow Bridge, High Court Water Metro terminal, and tree-lined pedestrian decks overlooking Vembanad Lake.',
    highlightTransit: 'Maharajas Metro Station (Line 1) + 500m shaded walk / Water Metro',
    sampleFrom: 'Vyttila Hub, Kochi',
    co2SavingsPreview: '2.9 kg CO₂ saved',
    tags: ['Kochi Metro', 'Water Metro Jetty', 'Pedestrian Promenade'],
  },
  {
    id: 'exp-koc-3',
    name: 'Hill Palace Museum & Heritage Park',
    city: 'Kochi',
    state: 'Kerala',
    category: 'Royal Archaeological Sanctuary',
    description:
      '54-acre terraced hillside palace complex in Tripunithura with deer park, botanical gardens, and historic Kochi royal collections.',
    highlightTransit: 'Tripunithura Metro Terminal (Line 1) + Shared E-Auto Feeder',
    sampleFrom: 'Aluva Metro Station, Kochi',
    co2SavingsPreview: '3.6 kg CO₂ saved',
    tags: ['Tripunithura Metro', 'E-Auto Feeder', '54-Acre Eco Park'],
  },
  {
    id: 'exp-koc-4',
    name: 'Kadambrayar Eco-Tourism & Kakkanad Water Metro',
    city: 'Kochi',
    state: 'Kerala',
    category: 'Backwater Eco Reserve',
    description:
      'Serene backwater stretch near Infopark Kakkanad with lakeside walking trails, electric Water Metro boats, and shaded green embankments.',
    highlightTransit: 'Kochi Water Metro (Vyttila to Kakkanad Jetty) + Electric Feeder Bus',
    sampleFrom: 'Vyttila Hub, Kochi',
    co2SavingsPreview: '3.1 kg CO₂ saved',
    tags: ['Water Metro', 'Electric Feeder', 'Backwater Trail'],
  },

  // Varanasi
  {
    id: 'exp-var-1',
    name: 'Dashashwamedh Ghat & Kashi Vishwanath Corridor',
    city: 'Varanasi',
    state: 'Uttar Pradesh',
    category: 'Spiritual Riverfront & Ancient Temples',
    description:
      'Sacred riverfront ghats famous for evening Ganga Aarti, connected via solar-powered electric boats and designated pedestrian heritage lanes.',
    highlightTransit: 'Varanasi Cantt Station + Clean E-Bus to Godowlia + Pedestrian Corridor',
    sampleFrom: 'Varanasi Junction',
    co2SavingsPreview: '2.7 kg CO₂ saved',
    tags: ['Solar E-Boat', 'E-Bus Transit', 'Sacred Pedestrian Walk'],
  },

  // Goa
  {
    id: 'exp-goa-1',
    name: 'Basilica of Bom Jesus & Old Goa Heritage',
    city: 'Old Goa',
    state: 'Goa',
    category: 'UNESCO Baroque Architecture',
    description:
      '16th-century Jesuit churches surrounded by coconut groves and Mandovi riverfront, served by Kadamba zero-emission electric buses.',
    highlightTransit: 'KTC Electric AC Bus from Panaji Central Bus Stand to Old Goa',
    sampleFrom: 'Panaji Bus Terminus, Goa',
    co2SavingsPreview: '3.1 kg CO₂ saved',
    tags: ['Kadamba EV Bus', 'Mandovi Ferry', 'Heritage Walk'],
  },

  // Agra
  {
    id: 'exp-agr-1',
    name: 'Taj Mahal & Mehtab Bagh Gardens',
    city: 'Agra',
    state: 'Uttar Pradesh',
    category: 'UNESCO World Wonder',
    description:
      'White marble mausoleum and sunset river gardens located inside the 500-meter Taj Trapezium Zone where only electric golf carts and battery rickshaws operate.',
    highlightTransit: 'Agra Metro (Taj East Gate Station) + Battery EV Shuttle',
    sampleFrom: 'Agra Cantt Railway Station',
    co2SavingsPreview: '3.5 kg CO₂ saved',
    tags: ['Agra Metro', 'Battery Cart Feeder', 'Pollution-Free Zone'],
  },

  // Chennai (Madras)
  {
    id: 'exp-chn-1',
    name: 'Marina Beach Promenade & San Thome Cathedral',
    city: 'Chennai',
    state: 'Tamil Nadu',
    category: 'Urban Beach & Historic Basilica',
    description:
      'Second longest urban beach in the world, served directly by Chennai MRTS elevated electric rail and MTC electric low-floor buses.',
    highlightTransit: 'Light House MRTS Station / Chennai Metro AG-DMS + MTC E-Bus',
    sampleFrom: 'Chennai Central Railway Station',
    co2SavingsPreview: '2.9 kg CO₂ saved',
    tags: ['MRTS Electric Rail', 'Beach Promenade', 'MTC Electric Bus'],
  },
  {
    id: 'exp-chn-2',
    name: 'Guindy National Park & Snake Park',
    city: 'Chennai',
    state: 'Tamil Nadu',
    category: 'Protected Urban Forest',
    description:
      'One of the smallest national parks inside a metropolis, preserving tropical dry evergreen scrub forest and spotted deer beside Guindy Metro.',
    highlightTransit: 'Little Mount or Guindy Metro Station (Blue Line) + MTC Feeder',
    sampleFrom: 'T. Nagar, Chennai',
    co2SavingsPreview: '2.3 kg CO₂ saved',
    tags: ['Chennai Metro Blue Line', 'Urban Wildlife', 'MTC Feeder'],
  },
  {
    id: 'exp-chn-3',
    name: 'Kapaleeshwarar Temple & Mylapore Tank Precinct',
    city: 'Chennai',
    state: 'Tamil Nadu',
    category: 'Dravidian Heritage Quarter',
    description:
      'Iconic 7th-century Dravidian gopuram and historic temple tank surrounded by shaded pedestrian heritage streets and MRTS connectivity.',
    highlightTransit: 'Thirumayilai MRTS Station (500m walk) / MTC Electric Circular',
    sampleFrom: 'Adyar, Chennai',
    co2SavingsPreview: '2.1 kg CO₂ saved',
    tags: ['MRTS Rail', 'Pedestrian Heritage', 'MTC Bus'],
  },
];

// Map sub-hubs/aliases to curated city keys for rich offline matching
const SUBURB_TO_CITY: Record<string, string> = {
  kakkanad: 'kochi',
  infopark: 'kochi',
  vyttila: 'kochi',
  tripunithura: 'kochi',
  thripunithura: 'kochi',
  aluva: 'kochi',
  edappally: 'kochi',
  lulu: 'kochi',
  ernakulam: 'kochi',
  cochin: 'kochi',
  madras: 'chennai',
  guindy: 'chennai',
  adyar: 'chennai',
  tambaram: 'chennai',
  mylapore: 'chennai',
  't nagar': 'chennai',
  't. nagar': 'chennai',
  indiranagar: 'bengaluru',
  koramangala: 'bengaluru',
  whitefield: 'bengaluru',
  bangalore: 'bengaluru',
  majestic: 'bengaluru',
  andheri: 'mumbai',
  bandra: 'mumbai',
  dadar: 'mumbai',
  colaba: 'mumbai',
  bombay: 'mumbai',
  'hauz khas': 'delhi',
  'connaught place': 'delhi',
  gurugram: 'delhi',
  noida: 'delhi',
  hitec: 'hyderabad',
  gachibowli: 'hyderabad',
  secunderabad: 'hyderabad',
  howrah: 'kolkata',
  'salt lake': 'kolkata',
  calcutta: 'kolkata',
  panaji: 'goa',
  panjim: 'goa',
};

function extractJsonArray(rawText: string): any[] | null {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    const direct = JSON.parse(cleaned);
    if (Array.isArray(direct)) return direct;
  } catch {
    // Try extracting outermost [...]
  }

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start !== -1 && end > start) {
    try {
      const sliced = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(sliced)) return sliced;
    } catch {
      return null;
    }
  }
  return null;
}

export async function getExploreDestinations(query: string): Promise<ExploreDestination[]> {
  const q = (query || '').trim();
  if (!q) {
    return CURATED_EXPLORE_DATABASE.slice(0, 8);
  }

  // 1. Try Gemini 2.5 Flash with Google Search grounding when GEMINI_API_KEY is available
  try {
    const ai = getGenAI();
    if (ai) {
      const prompt = `You are an expert sustainable travel and eco-tourism guide for India.
The user wants to explore attractions in or near: "${q}".
Use Google Search grounding to verify 4 to 6 authentic, popular or scenic attractions, parks, historic monuments, cultural centers, or eco-tourism landmarks located in or nearest to "${q}".
For each attraction, provide practical, low-carbon public transit connectivity (such as local metro/suburban rail, Water Metro, electric city bus, electric auto-rickshaw feeder, cycling paths, or walking corridors).

Return ONLY a raw JSON array (no markdown fences, no commentary) of objects with these exact string/array properties:
[
  {
    "name": "Exact attraction name",
    "city": "City or district",
    "state": "State or region",
    "category": "Short 2-4 word category",
    "description": "2-3 engaging sentences describing the landmark and sustainable access.",
    "highlightTransit": "Real transit connectivity (e.g. Kochi Water Metro / Metro Line 1 / Electric Bus)",
    "sampleFrom": "Well-known departure hub in that area",
    "co2SavingsPreview": "Realistic CO2 savings string e.g. '3.4 kg CO₂ saved'",
    "tags": ["Tag 1", "Tag 2", "Tag 3"]
  }
]`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      if (response.text) {
        const parsed = extractJsonArray(response.text);
        if (parsed && parsed.length > 0) {
          return parsed
            .filter((item) => item && item.name && item.description)
            .map((item, idx) => ({
              id: `gemini-exp-${Date.now()}-${idx}`,
              name: String(item.name),
              city: String(item.city || q),
              state: String(item.state || ''),
              category: String(item.category || 'Scenic Landmark'),
              description: String(item.description),
              highlightTransit: String(
                item.highlightTransit || 'Electric City Bus / Metro Feeder'
              ),
              sampleFrom: String(item.sampleFrom || `${q} Transit Hub`),
              co2SavingsPreview: String(item.co2SavingsPreview || '2.8 kg CO₂ saved'),
              tags:
                Array.isArray(item.tags) && item.tags.length > 0
                  ? item.tags.map(String).slice(0, 3)
                  : ['Clean Transit', 'Eco Tourism'],
            }));
        }
      }
    }
  } catch (err) {
    console.warn('Gemini explore attractions fallback activated:', err);
  }

  // 2. Fallback: Match curated database (including city/suburb/alias mapping)
  const qLower = q.toLowerCase();
  let effectiveQuery = qLower;
  for (const [suburb, mappedCity] of Object.entries(SUBURB_TO_CITY)) {
    if (qLower.includes(suburb)) {
      effectiveQuery = mappedCity;
      break;
    }
  }

  const matchedCurated = CURATED_EXPLORE_DATABASE.filter((item) => {
    const c = item.city.toLowerCase();
    const s = item.state.toLowerCase();
    const n = item.name.toLowerCase();
    const d = item.description.toLowerCase();
    return (
      c.includes(qLower) ||
      s.includes(qLower) ||
      n.includes(qLower) ||
      d.includes(qLower) ||
      c.includes(effectiveQuery) ||
      n.includes(effectiveQuery)
    );
  });

  if (matchedCurated.length > 0) {
    return matchedCurated;
  }

  // 3. Smart Photon-enriched dynamic attraction fallback for any Indian town/region
  let cityLabel = q.charAt(0).toUpperCase() + q.slice(1);
  let stateLabel = 'India';
  try {
    const photonHits = await fetchPhotonSuggestions(q);
    if (photonHits.length > 0) {
      cityLabel = photonHits[0].city || photonHits[0].primary || cityLabel;
      stateLabel = photonHits[0].state || stateLabel;
    }
  } catch {
    // Ignore
  }

  return [
    {
      id: `gen-1-${Date.now()}`,
      name: `${cityLabel} Heritage Quarter & Historic Bazaar`,
      city: cityLabel,
      state: stateLabel,
      category: 'Historical Core & Architecture',
      description: `Historic cultural core of ${cityLabel} featuring centuries of regional architecture, shaded pedestrian market lanes, and artisan landmarks.`,
      highlightTransit: `Central Railway / Bus Stand + Shared Electric Auto & Pedestrian Heritage Lane`,
      sampleFrom: `${cityLabel} Railway Station`,
      co2SavingsPreview: '3.1 kg CO₂ saved',
      tags: ['Pedestrian Zone', 'Electric Feeder', 'Heritage Corridor'],
    },
    {
      id: `gen-2-${Date.now()}`,
      name: `${cityLabel} Botanical Park & Urban Green Reserve`,
      city: cityLabel,
      state: stateLabel,
      category: 'Botanical Reserve & Lake',
      description: `Lush urban botanical sanctuary in ${cityLabel} featuring native tree canopies, shaded walking loops, and non-motorized bicycle access.`,
      highlightTransit: `State Electric City Bus Route + Public Bicycle Share Dock`,
      sampleFrom: `${cityLabel} City Center`,
      co2SavingsPreview: '2.5 kg CO₂ saved',
      tags: ['Electric City Bus', 'Cycle Share Dock', 'Zero Emission Zone'],
    },
    {
      id: `gen-3-${Date.now()}`,
      name: `${cityLabel} Waterfront Promenade & Cultural Plaza`,
      city: cityLabel,
      state: stateLabel,
      category: 'Waterfront Public Space',
      description: `Scenic landscaped promenade in ${cityLabel} offering open-air cultural plazas, sunset overlooks, and clean electric feeder connectivity.`,
      highlightTransit: `Direct City Electric Bus + Shared E-Rickshaw Last Mile`,
      sampleFrom: `${cityLabel} Central Bus Terminus`,
      co2SavingsPreview: '3.7 kg CO₂ saved',
      tags: ['Clean Transit', 'Waterfront Trail', 'E-Rickshaw'],
    },
    {
      id: `gen-4-${Date.now()}`,
      name: `${cityLabel} Scenic Overlook & Eco Sanctuary`,
      city: cityLabel,
      state: stateLabel,
      category: 'Scenic Viewpoint & Nature Trail',
      description: `Panoramic natural viewpoint near ${cityLabel} preserved with clean-zone shuttle access and shaded walking pathways.`,
      highlightTransit: `Municipal Electric Shuttle to Base + Eco Walking Trail`,
      sampleFrom: `${cityLabel} Transit Hub`,
      co2SavingsPreview: '4.2 kg CO₂ saved',
      tags: ['Eco Shuttle', 'Walking Trail', 'Panoramic Vista'],
    },
  ];
}
