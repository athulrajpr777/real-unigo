import { GoogleGenAI } from '@google/genai';
import type { RoutePlanResult, RouteOption, TransitSegment, TransportMode } from '../types.ts';
import { getRouteWeather, geocodeLocation } from './weather.ts';

interface PlanRouteParams {
  from: string;
  to: string;
  travelDate?: string;
  passengerCount?: number;
  departureTime?: string;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function enrichWithWeather(result: RoutePlanResult): Promise<RoutePlanResult> {
  try {
    const weather = await getRouteWeather(
      result.resolvedFrom || result.from,
      result.resolvedTo || result.to
    );
    return {
      ...result,
      originWeather: weather.originWeather,
      destinationWeather: weather.destinationWeather,
    };
  } catch (err) {
    console.warn('[Weather Service] Could not enrich routes with weather:', err);
    return result;
  }
}

interface CityTransitProfile {
  cityName: string;
  metroName: string;
  metroLine: string;
  busOperator: string;
  cycleShare: string;
  hasWaterMetro: boolean;
  waterMetroRoute?: string;
  suburbanRail?: string;
}

function detectCityProfile(queryLower: string, cleanFrom: string, cleanTo: string): CityTransitProfile {
  if (
    queryLower.includes('kochi') ||
    queryLower.includes('cochin') ||
    queryLower.includes('ernakulam') ||
    queryLower.includes('edappally') ||
    queryLower.includes('lulu') ||
    queryLower.includes('infopark') ||
    queryLower.includes('kakkanad') ||
    queryLower.includes('vyttila') ||
    queryLower.includes('tripunithura') ||
    queryLower.includes('thripunithura') ||
    queryLower.includes('aluva') ||
    queryLower.includes('fort kochi')
  ) {
    const involvesWater =
      queryLower.includes('kakkanad') ||
      queryLower.includes('infopark') ||
      queryLower.includes('vyttila') ||
      queryLower.includes('fort kochi') ||
      queryLower.includes('high court') ||
      queryLower.includes('marine drive');
    return {
      cityName: 'Kochi Multimodal Grid (Metro, Water Metro & Feeders)',
      metroName: 'Kochi Metro Line 1',
      metroLine: 'Aluva – Edappally – Palarivattom – Vyttila – Tripunithura Corridor',
      busOperator: 'Kochi City Bus & Metro Electric Feeder',
      cycleShare: 'Kochi Metro Public Bicycle Share',
      hasWaterMetro: true,
      waterMetroRoute: involvesWater
        ? 'Kochi Water Metro Electric Hybrid Ferry (Vyttila / High Court – Kakkanad / Fort Kochi)'
        : 'Kochi Water Metro Electric Ferry Connector',
    };
  }

  if (
    queryLower.includes('chennai') ||
    queryLower.includes('madras') ||
    queryLower.includes('t nagar') ||
    queryLower.includes('t. nagar') ||
    queryLower.includes('adyar') ||
    queryLower.includes('guindy') ||
    queryLower.includes('omr') ||
    queryLower.includes('tambaram') ||
    queryLower.includes('anna nagar') ||
    queryLower.includes('marina beach')
  ) {
    return {
      cityName: 'Chennai (Madras) Multimodal Grid (CMRL, MRTS & MTC)',
      metroName: 'Chennai Metro (CMRL Blue/Green Line)',
      metroLine: 'Chennai Central – Guindy – Airport / Anna Nagar Corridor',
      busOperator: 'MTC Low-Floor Electric City Bus',
      cycleShare: 'SmartBike Chennai Dock',
      hasWaterMetro: false,
      suburbanRail: 'Chennai Suburban EMU / MRTS Elevated Rail',
    };
  }

  if (
    queryLower.includes('delhi') ||
    queryLower.includes('gurugram') ||
    queryLower.includes('gurgaon') ||
    queryLower.includes('noida') ||
    queryLower.includes('hauz khas') ||
    queryLower.includes('connaught') ||
    queryLower.includes('rajiv chowk') ||
    queryLower.includes('cyber hub') ||
    queryLower.includes('saket') ||
    queryLower.includes('dwarka') ||
    queryLower.includes('chandni chowk')
  ) {
    return {
      cityName: 'Delhi NCR Transit Grid (DMRC / DTC Electric)',
      metroName: 'Delhi Metro (DMRC)',
      metroLine: 'Yellow / Blue / Magenta Interchange via Rajiv Chowk & Hauz Khas',
      busOperator: 'DTC Low-Floor Electric AC Bus',
      cycleShare: 'Yulu Miracle / DMRC Smart Bike Dock',
      hasWaterMetro: false,
    };
  }

  if (
    queryLower.includes('mumbai') ||
    queryLower.includes('bombay') ||
    queryLower.includes('bandra') ||
    queryLower.includes('andheri') ||
    queryLower.includes('csmt') ||
    queryLower.includes('churchgate') ||
    queryLower.includes('bkc') ||
    queryLower.includes('dadar') ||
    queryLower.includes('colaba') ||
    queryLower.includes('nariman') ||
    queryLower.includes('powai') ||
    queryLower.includes('ghatkopar')
  ) {
    return {
      cityName: 'Mumbai MMR Transit (Suburban EMU, Metro & BEST)',
      metroName: 'Mumbai Metro & Suburban EMU Rail',
      metroLine: 'Western / Central Local & Aqua/Blue Metro Line',
      busOperator: 'BEST Electric AC City Bus',
      cycleShare: 'MYBYK Station Hub',
      hasWaterMetro: false,
      suburbanRail: 'Western / Central Suburban Electric Local',
    };
  }

  if (
    queryLower.includes('bengaluru') ||
    queryLower.includes('bangalore') ||
    queryLower.includes('indiranagar') ||
    queryLower.includes('koramangala') ||
    queryLower.includes('whitefield') ||
    queryLower.includes('majestic') ||
    queryLower.includes('electronic city') ||
    queryLower.includes('mg road') ||
    queryLower.includes('kempegowda') ||
    queryLower.includes('hsr layout') ||
    queryLower.includes('bellandur')
  ) {
    return {
      cityName: 'Bengaluru Namma Metro & BMTC Electric Grid',
      metroName: 'Namma Metro (Purple / Green Line)',
      metroLine: 'Direct Metro via Kempegowda Majestic Interchange',
      busOperator: 'BMTC Vajra / Electric City Bus',
      cycleShare: 'Yulu Move Smart Bike Dock',
      hasWaterMetro: false,
    };
  }

  if (
    queryLower.includes('hyderabad') ||
    queryLower.includes('hitec') ||
    queryLower.includes('gachibowli') ||
    queryLower.includes('secunderabad') ||
    queryLower.includes('ameerpet') ||
    queryLower.includes('charminar') ||
    queryLower.includes('banjara') ||
    queryLower.includes('jubilee')
  ) {
    return {
      cityName: 'Hyderabad Metro & TSRTC Electric Grid',
      metroName: 'Hyderabad Metro (Blue / Red Line)',
      metroLine: 'Direct Rail Corridor via Ameerpet / MGBS Interchange',
      busOperator: 'TSRTC Pushpak & Electric City Express',
      cycleShare: 'SmartBike Hyderabad Hub',
      hasWaterMetro: false,
    };
  }

  if (
    queryLower.includes('kolkata') ||
    queryLower.includes('calcutta') ||
    queryLower.includes('howrah') ||
    queryLower.includes('salt lake') ||
    queryLower.includes('esplanade') ||
    queryLower.includes('park street') ||
    queryLower.includes('new town')
  ) {
    return {
      cityName: 'Kolkata Multimodal Grid (Underwater Metro, Tram & Ferry)',
      metroName: 'Kolkata Metro (Green / Blue Line)',
      metroLine: 'Esplanade – Howrah Underwater Tunnel / Sector V Corridor',
      busOperator: 'WBTC Electric AC Bus & Heritage Electric Tram',
      cycleShare: 'New Town Green Cycle Dock',
      hasWaterMetro: true,
      waterMetroRoute: 'Hooghly River Electric Ferry Service',
    };
  }

  if (
    queryLower.includes('pune') ||
    queryLower.includes('hinjewadi') ||
    queryLower.includes('koregaon') ||
    queryLower.includes('shivajinagar')
  ) {
    return {
      cityName: 'Pune Metro & PMPML Electric Grid',
      metroName: 'Pune Metro (Purple / Aqua Line)',
      metroLine: 'Shivajinagar – Pune Station – Vanaz / Pimpri Corridor',
      busOperator: 'PMPML Olectra Electric AC Bus',
      cycleShare: 'PEDL / Smart Cycle Dock',
      hasWaterMetro: false,
    };
  }

  return {
    cityName: 'India Urban Sustainable Transit Grid',
    metroName: 'Electric Metro / Rapid Rail',
    metroLine: `Direct urban transit corridor between ${cleanFrom} and ${cleanTo}`,
    busOperator: 'State Electric City Bus Fleet',
    cycleShare: 'SmartBike / Public Pedal Hub',
    hasWaterMetro: false,
  };
}

// Smart, geocode-aware Indian multimodal fallback/estimator engine
async function generateSmartFallbackRoutes(params: PlanRouteParams): Promise<RoutePlanResult> {
  const cleanFrom = params.from.trim() || 'Starting Point';
  const cleanTo = params.to.trim() || 'Destination';
  const pax = Math.max(1, Number(params.passengerCount) || 1);
  const depWindow = params.departureTime || 'Now / Immediate';
  const isPeakHour =
    depWindow.toLowerCase().includes('peak') || depWindow.toLowerCase().includes('rush');
  const peakFactor = isPeakHour ? 1.18 : 1.0;

  // Attempt real geocoding for accurate distance & resolved names
  let resolvedFrom = cleanFrom;
  let resolvedTo = cleanTo;
  let estimatedKm = 13.5;

  try {
    const [geoFrom, geoTo] = await Promise.all([
      geocodeLocation(cleanFrom),
      geocodeLocation(cleanTo),
    ]);

    if (geoFrom?.resolvedName) resolvedFrom = geoFrom.resolvedName;
    if (geoTo?.resolvedName) resolvedTo = geoTo.resolvedName;

    if (geoFrom && geoTo) {
      const straightKm = haversineKm(geoFrom.lat, geoFrom.lon, geoTo.lat, geoTo.lon);
      if (straightKm < 1.2) {
        estimatedKm = 3.2;
      } else {
        estimatedKm = Number((straightKm * 1.26).toFixed(1));
      }
    }
  } catch {
    // Keep sensible default distance
  }

  const queryLower = `${cleanFrom} ${cleanTo} ${resolvedFrom} ${resolvedTo}`.toLowerCase();
  const isIntercity = estimatedKm > 45;

  // Solo car baseline (155g CO2/km per car, ₹11.5/km fuel)
  const carDuration = isIntercity
    ? Math.round(estimatedKm * 1.05 * peakFactor)
    : Math.max(18, Math.round(estimatedKm * 2.7 * peakFactor));
  const carsReplaced = Math.ceil(pax / 3);
  const carCo2Baseline = Number(((estimatedKm * 155 * carsReplaced) / 1000).toFixed(2));
  const carFuelCost = Math.round(estimatedKm * 11.5 * carsReplaced);

  // INTERCITY ENGINE (> 45 km between cities, e.g. Kochi -> Chennai, Delhi -> Jaipur)
  if (isIntercity) {
    const railMinutes = Math.max(75, Math.round((estimatedKm / 68) * 60));
    const vandeBharatMinutes = Math.max(60, Math.round((estimatedKm / 85) * 60));
    const intercityBusMinutes = Math.max(95, Math.round((estimatedKm / 52) * 60 * peakFactor));

    const railFarePerPax = Math.max(65, Math.round(estimatedKm * 0.55));
    const busFarePerPax = Math.max(90, Math.round(estimatedKm * 1.15));
    const expressRailFarePerPax = Math.max(220, Math.round(estimatedKm * 1.85));
    const evPoolFareTotal = Math.max(450, Math.round(estimatedKm * 5.2 * carsReplaced));

    // 1. CHEAPEST (RECOMMENDED): Intercity Electric / Express Rail Second Sitting
    const chpSegs: TransitSegment[] = [
      {
        id: 'seg-ic-chp-1',
        mode: 'bus',
        modeLabel: 'City Feeder Bus',
        title: `Local Feeder Bus to ${cleanFrom} Rail Hub`,
        detail: `Board local city bus from ${cleanFrom} to main railway junction`,
        durationMinutes: 18,
        distanceKm: 5.5,
        co2Grams: 110 * pax,
        badgeCode: 'B',
        colorVariant: 'amber',
      },
      {
        id: 'seg-ic-chp-2',
        mode: 'train',
        modeLabel: 'Indian Railways Electric Express',
        title: `Indian Railways Superfast / Intercity Express (2S)`,
        detail: `Electrified mainline rail corridor from ${resolvedFrom} to ${resolvedTo}`,
        durationMinutes: railMinutes,
        distanceKm: Number((estimatedKm - 9).toFixed(1)),
        co2Grams: Math.round(estimatedKm * 14 * pax),
        badgeCode: 'T',
        colorVariant: 'amber',
        notes: '100% electrified broad-gauge Indian Railways corridor',
      },
      {
        id: 'seg-ic-chp-3',
        mode: 'bus',
        modeLabel: 'City Bus / E-Auto',
        title: `Local Transit Connector to ${cleanTo}`,
        detail: `Exit destination station and take local city bus/e-auto to ${cleanTo}`,
        durationMinutes: 15,
        distanceKm: 3.5,
        co2Grams: 75 * pax,
        badgeCode: 'B',
        colorVariant: 'amber',
      },
    ];
    const chpDur = chpSegs.reduce((s, x) => s + x.durationMinutes, 0);
    const chpCo2 = Number((chpSegs.reduce((s, x) => s + x.co2Grams, 0) / 1000).toFixed(2));
    const chpCost = (railFarePerPax + 30) * pax;

    const cheapestOption: RouteOption = {
      id: `opt-cheapest-${Date.now()}`,
      priorityCategory: 'cheapest',
      categoryLabel: 'Cheapest',
      subtitle: `Lowest ₹ fare via electrified Indian Railways (${pax} pax)`,
      isRecommended: true,
      durationMinutes: chpDur,
      durationFormatted: `${chpDur} min`,
      distanceKm: estimatedKm,
      co2EmittedKg: chpCo2,
      co2SavedKg: Number(Math.max(0.5, carCo2Baseline - chpCo2).toFixed(2)),
      co2SavingsPercent: Math.min(96, Math.max(40, Math.round(((carCo2Baseline - chpCo2) / Math.max(0.5, carCo2Baseline)) * 100))),
      estimatedCostInr: chpCost,
      transfersCount: 2,
      primaryModes: ['bus', 'train'],
      segments: chpSegs,
      highlights: [
        `Lowest fare at ₹${chpCost} total for ${pax} passenger(s)`,
        'Electrified rail avoids highway fuel burn & tolls',
        'High luggage capacity & predictable timetable',
      ],
    };

    // 2. LOW EMISSION: Electrified Rail + Smart Cycle / Metro Last Mile
    const ecoSegs: TransitSegment[] = [
      {
        id: 'seg-ic-eco-1',
        mode: 'ev_auto',
        modeLabel: 'Shared E-Auto',
        title: 'Zero-Tailpipe E-Auto to Station',
        detail: `Shared electric auto from ${cleanFrom} to main electric rail terminal`,
        durationMinutes: 14,
        distanceKm: 4.0,
        co2Grams: 55,
        badgeCode: 'E',
        colorVariant: 'emerald',
      },
      {
        id: 'seg-ic-eco-2',
        mode: 'train',
        modeLabel: 'Electrified Rail Express',
        title: 'Indian Railways Electric Locomotive Express',
        detail: `Regenerative-braking electric train towards ${resolvedTo}`,
        durationMinutes: railMinutes,
        distanceKm: Number((estimatedKm - 6).toFixed(1)),
        co2Grams: Math.round(estimatedKm * 12 * pax),
        badgeCode: 'T',
        colorVariant: 'emerald',
        notes: 'Lowest per-passenger carbon footprint across intercity India',
      },
      {
        id: 'seg-ic-eco-3',
        mode: 'bicycle',
        modeLabel: 'Smart Cycle / Metro',
        title: 'Destination Metro / Bicycle Share',
        detail: `Zero-emission last-mile connector to ${cleanTo}`,
        durationMinutes: 10,
        distanceKm: 2.0,
        co2Grams: 0,
        badgeCode: 'S',
        colorVariant: 'emerald',
      },
    ];
    const ecoDur = ecoSegs.reduce((s, x) => s + x.durationMinutes, 0);
    const ecoCo2 = Number((ecoSegs.reduce((s, x) => s + x.co2Grams, 0) / 1000).toFixed(2));
    const ecoCost = (railFarePerPax + 45) * pax;

    const ecoOption: RouteOption = {
      id: `opt-eco-${Date.now()}`,
      priorityCategory: 'eco_friendly',
      categoryLabel: 'Low Emission',
      subtitle: 'Minimum carbon footprint via electric rail & active last mile',
      isRecommended: false,
      durationMinutes: ecoDur,
      durationFormatted: `${ecoDur} min`,
      distanceKm: estimatedKm,
      co2EmittedKg: ecoCo2,
      co2SavedKg: Number(Math.max(0.5, carCo2Baseline - ecoCo2).toFixed(2)),
      co2SavingsPercent: Math.min(97, Math.max(45, Math.round(((carCo2Baseline - ecoCo2) / Math.max(0.5, carCo2Baseline)) * 100))),
      estimatedCostInr: ecoCost,
      transfersCount: 2,
      primaryModes: ['ev_auto', 'train', 'bicycle'],
      segments: ecoSegs,
      highlights: [
        'Lowest carbon footprint per passenger-km',
        'Zero fossil fuel last-mile connections',
        'Avoids highway traffic congestion completely',
      ],
    };

    // 3. FASTEST: Vande Bharat / Shatabdi Express + EV Ridepool
    const effSegs: TransitSegment[] = [
      {
        id: 'seg-ic-eff-1',
        mode: 'ev_ridepool',
        modeLabel: 'EV Cab Pickup',
        title: 'Direct EV Cab to Express Terminal',
        detail: `Quick doorstep EV pickup at ${cleanFrom}`,
        durationMinutes: 12,
        distanceKm: 4.5,
        co2Grams: 70,
        badgeCode: 'C',
        colorVariant: 'blue',
      },
      {
        id: 'seg-ic-eff-2',
        mode: 'train',
        modeLabel: 'Vande Bharat / Express Rail',
        title: 'Semi-High-Speed Vande Bharat / Shatabdi Chair Car',
        detail: `Express non-stop rail corridor towards ${resolvedTo}`,
        durationMinutes: vandeBharatMinutes,
        distanceKm: Number((estimatedKm - 8).toFixed(1)),
        co2Grams: Math.round(estimatedKm * 16 * pax),
        badgeCode: 'T',
        colorVariant: 'blue',
        notes: 'Fastest scheduled intercity electric train service',
      },
      {
        id: 'seg-ic-eff-3',
        mode: 'ev_ridepool',
        modeLabel: 'EV Ridepool Drop',
        title: 'Express EV Drop at Destination',
        detail: `Direct EV cab from destination station to ${cleanTo}`,
        durationMinutes: 11,
        distanceKm: 3.5,
        co2Grams: 60,
        badgeCode: 'C',
        colorVariant: 'blue',
      },
    ];
    const effDur = effSegs.reduce((s, x) => s + x.durationMinutes, 0);
    const effCo2 = Number((effSegs.reduce((s, x) => s + x.co2Grams, 0) / 1000).toFixed(2));
    const effCost = expressRailFarePerPax * pax + 160 * carsReplaced;

    const efficientOption: RouteOption = {
      id: `opt-eff-${Date.now()}`,
      priorityCategory: 'efficient',
      categoryLabel: 'Fastest',
      subtitle: 'Semi-high-speed electric rail with doorstep EV transfers',
      isRecommended: false,
      durationMinutes: effDur,
      durationFormatted: `${effDur} min`,
      distanceKm: estimatedKm,
      co2EmittedKg: effCo2,
      co2SavedKg: Number(Math.max(0.5, carCo2Baseline - effCo2).toFixed(2)),
      co2SavingsPercent: Math.min(94, Math.max(35, Math.round(((carCo2Baseline - effCo2) / Math.max(0.5, carCo2Baseline)) * 100))),
      estimatedCostInr: effCost,
      transfersCount: 2,
      primaryModes: ['ev_ridepool', 'train'],
      segments: effSegs,
      highlights: [
        'Fastest total transit time across cities',
        'Reserved AC chair car comfort & Wi-Fi',
        'Doorstep electric cab transfers at both ends',
      ],
    };

    // 4. CONVENIENT: State Intercity Electric AC Coach / Shared EV Highway Pool
    const convSegs: TransitSegment[] = [
      {
        id: 'seg-ic-conv-1',
        mode: 'ev_auto',
        modeLabel: 'E-Auto Pickup',
        title: 'Doorstep Feeder to Highway Express Hub',
        detail: `Pickup from ${cleanFrom} to nearest express bus boarding point`,
        durationMinutes: 12,
        distanceKm: 3.0,
        co2Grams: 65,
        badgeCode: 'E',
        colorVariant: 'purple',
      },
      {
        id: 'seg-ic-conv-2',
        mode: 'bus',
        modeLabel: 'State Intercity AC Electric Coach',
        title: 'State Transport AC Electric / Low-Emission Express',
        detail: `Direct highway express coach to ${resolvedTo} central terminus`,
        durationMinutes: intercityBusMinutes,
        distanceKm: Number((estimatedKm - 3).toFixed(1)),
        co2Grams: Math.round(estimatedKm * 28 * pax),
        badgeCode: 'B',
        colorVariant: 'purple',
        notes: 'Single-seat highway journey with minimal transfers',
      },
    ];
    const convDur = convSegs.reduce((s, x) => s + x.durationMinutes, 0);
    const convCo2 = Number((convSegs.reduce((s, x) => s + x.co2Grams, 0) / 1000).toFixed(2));
    const convCost = Math.min(evPoolFareTotal, busFarePerPax * pax + 50 * carsReplaced);

    const convenientOption: RouteOption = {
      id: `opt-conv-${Date.now()}`,
      priorityCategory: 'convenient',
      categoryLabel: 'Convenient',
      subtitle: 'Single-transfer AC intercity coach with doorstep pickup',
      isRecommended: false,
      durationMinutes: convDur,
      durationFormatted: `${convDur} min`,
      distanceKm: estimatedKm,
      co2EmittedKg: convCo2,
      co2SavedKg: Number(Math.max(0.5, carCo2Baseline - convCo2).toFixed(2)),
      co2SavingsPercent: Math.min(88, Math.max(30, Math.round(((carCo2Baseline - convCo2) / Math.max(0.5, carCo2Baseline)) * 100))),
      estimatedCostInr: convCost,
      transfersCount: 1,
      primaryModes: ['ev_auto', 'bus'],
      segments: convSegs,
      highlights: [
        'Only 1 easy transfer between doorstep and AC coach',
        'Frequent departures throughout the day',
        'Comfortable AC seating with zero driving fatigue',
      ],
    };

    return {
      from: cleanFrom,
      to: cleanTo,
      resolvedFrom,
      resolvedTo,
      cityOrRegion: `Intercity Rail & Highway Corridor (~${estimatedKm} km)`,
      distanceEstimateKm: estimatedKm,
      baselineSoloCarCo2Kg: carCo2Baseline,
      baselineSoloCarDurationMinutes: carDuration,
      baselineSoloCarCostInr: carFuelCost,
      routes: [cheapestOption, ecoOption, efficientOption, convenientOption],
      sustainabilityInsight: `Choosing Indian Railways from ${cleanFrom} to ${cleanTo} for ${pax} passenger(s) saves ${cheapestOption.co2SavedKg} kg CO2 and keeps fares at ₹${cheapestOption.estimatedCostInr}.`,
      timestamp: Date.now(),
      travelDate: params.travelDate,
      passengerCount: pax,
      departureTime: depWindow,
    };
  }

  // INTRA-CITY URBAN TRANSIT ENGINE (<= 45 km)
  const profile = detectCityProfile(queryLower, cleanFrom, cleanTo);
  const metroDist = Number(Math.max(1.8, estimatedKm * 0.82).toFixed(1));
  const metroMins = Math.max(8, Math.round((metroDist / 32) * 60));
  const busMins = Math.max(12, Math.round((estimatedKm / 18) * 60 * peakFactor));

  const busFarePerPax = estimatedKm <= 5 ? 10 : estimatedKm <= 12 ? 15 : estimatedKm <= 20 ? 25 : 35;
  const metroFarePerPax = estimatedKm <= 5 ? 20 : estimatedKm <= 12 ? 30 : estimatedKm <= 20 ? 40 : 50;

  // 1. CHEAPEST (RECOMMENDED): Direct City Electric Bus / Suburban Rail
  const cheapestSegments: TransitSegment[] = [
    {
      id: 'seg-chp-1',
      mode: 'walking',
      modeLabel: 'Walk',
      title: 'Walk to Nearest Bus Shelter',
      detail: `Walk 300m from ${cleanFrom} to nearest city transit stop`,
      durationMinutes: 4,
      distanceKm: 0.3,
      co2Grams: 0,
      badgeCode: 'W',
      colorVariant: 'amber',
    },
    {
      id: 'seg-chp-2',
      mode: profile.suburbanRail && estimatedKm > 10 ? 'train' : 'bus',
      modeLabel: profile.suburbanRail && estimatedKm > 10 ? profile.suburbanRail : 'Electric City Bus',
      title: profile.suburbanRail && estimatedKm > 10 ? profile.suburbanRail : profile.busOperator,
      detail: `Direct transit route from ${cleanFrom} corridor towards ${cleanTo}`,
      durationMinutes: profile.suburbanRail && estimatedKm > 10 ? Math.max(14, Math.round(estimatedKm * 1.6)) : busMins,
      distanceKm: Number(Math.max(1.5, estimatedKm - 0.6).toFixed(1)),
      co2Grams: Math.round(estimatedKm * 24 * pax),
      badgeCode: profile.suburbanRail && estimatedKm > 10 ? 'T' : 'B',
      colorVariant: 'amber',
      notes: 'Most economical public fare with high daily frequency',
    },
    {
      id: 'seg-chp-3',
      mode: 'walking',
      modeLabel: 'Walk',
      title: 'Walk to Destination',
      detail: `Alight at stop and walk 300m to ${cleanTo}`,
      durationMinutes: 4,
      distanceKm: 0.3,
      co2Grams: 0,
      badgeCode: 'W',
      colorVariant: 'amber',
    },
  ];

  const chpTotalDuration = cheapestSegments.reduce((acc, s) => acc + s.durationMinutes, 0);
  const chpCo2Emitted = Number(
    (cheapestSegments.reduce((acc, s) => acc + s.co2Grams, 0) / 1000).toFixed(2)
  );
  const chpCostTotal = busFarePerPax * pax;

  const cheapestOption: RouteOption = {
    id: `opt-cheapest-${Date.now()}`,
    priorityCategory: 'cheapest',
    categoryLabel: 'Cheapest',
    subtitle: `Lowest ₹ fare via ${profile.busOperator} (${pax} pax)`,
    isRecommended: true,
    durationMinutes: chpTotalDuration,
    durationFormatted: `${chpTotalDuration} min`,
    distanceKm: estimatedKm,
    co2EmittedKg: chpCo2Emitted,
    co2SavedKg: Number(Math.max(0.3, carCo2Baseline - chpCo2Emitted).toFixed(2)),
    co2SavingsPercent: Math.min(95, Math.max(50, Math.round(((carCo2Baseline - chpCo2Emitted) / Math.max(0.4, carCo2Baseline)) * 100))),
    estimatedCostInr: chpCostTotal,
    transfersCount: 0,
    primaryModes: ['walking', profile.suburbanRail && estimatedKm > 10 ? 'train' : 'bus'],
    segments: cheapestSegments,
    highlights: [
      `Most affordable fare at ₹${chpCostTotal} total (₹${busFarePerPax}/person)`,
      'Direct route with zero intermediate transfers',
      'Clean public transit fleet cuts road congestion',
    ],
  };

  // 2. LOW EMISSION (Water Metro / Metro + Cycle Share)
  const ecoMiddleMode: TransportMode = profile.hasWaterMetro && queryLower.match(/kakkanad|infopark|vyttila|fort kochi|high court|howrah/)
    ? 'ferry'
    : 'metro';

  const ecoSegments: TransitSegment[] = [
    {
      id: 'seg-eco-1',
      mode: 'bicycle',
      modeLabel: 'Smart Cycle Share',
      title: profile.cycleShare,
      detail: `First-mile bicycle dock near ${cleanFrom} to nearest rapid transit hub`,
      durationMinutes: 6,
      distanceKm: 1.2,
      co2Grams: 0,
      badgeCode: 'S',
      colorVariant: 'emerald',
      notes: 'Zero tailpipe emissions active mobility',
    },
    {
      id: 'seg-eco-2',
      mode: ecoMiddleMode,
      modeLabel: ecoMiddleMode === 'ferry' ? 'Water Metro Electric Ferry' : profile.metroName,
      title:
        ecoMiddleMode === 'ferry'
          ? profile.waterMetroRoute || 'Kochi Water Metro Electric Ferry'
          : profile.metroName,
      detail:
        ecoMiddleMode === 'ferry'
          ? `Zero-emission lithium-titanate electric boat + feeder towards ${cleanTo}`
          : `${profile.metroLine} towards ${cleanTo}`,
      durationMinutes: ecoMiddleMode === 'ferry' ? Math.max(14, Math.round(metroMins * 1.15)) : metroMins,
      distanceKm: metroDist,
      co2Grams: Math.round(metroDist * (ecoMiddleMode === 'ferry' ? 10 : 16) * pax),
      badgeCode: ecoMiddleMode === 'ferry' ? 'F' : 'M',
      colorVariant: 'emerald',
      notes:
        ecoMiddleMode === 'ferry'
          ? 'Electric hybrid Water Metro vessel with AC cabin'
          : 'Solar-assisted electric rail with regenerative braking',
    },
    {
      id: 'seg-eco-3',
      mode: 'walking',
      modeLabel: 'Pedestrian Walk',
      title: 'Shaded Pedestrian Walk',
      detail: `Exit concourse and walk 350m to ${cleanTo}`,
      durationMinutes: 5,
      distanceKm: 0.4,
      co2Grams: 0,
      badgeCode: 'W',
      colorVariant: 'emerald',
    },
  ];

  const ecoTotalDuration = ecoSegments.reduce((acc, s) => acc + s.durationMinutes, 0);
  const ecoCo2Emitted = Number(
    (ecoSegments.reduce((acc, s) => acc + s.co2Grams, 0) / 1000).toFixed(2)
  );
  const ecoCostTotal = (metroFarePerPax + 10) * pax;

  const ecoOption: RouteOption = {
    id: `opt-eco-${Date.now()}`,
    priorityCategory: 'eco_friendly',
    categoryLabel: 'Low Emission',
    subtitle:
      ecoMiddleMode === 'ferry'
        ? 'Ultra-low emission Water Metro & active cycle share'
        : 'Solar-powered Metro rail with active cycle first-mile',
    isRecommended: false,
    durationMinutes: ecoTotalDuration,
    durationFormatted: `${ecoTotalDuration} min`,
    distanceKm: estimatedKm,
    co2EmittedKg: ecoCo2Emitted,
    co2SavedKg: Number(Math.max(0.3, carCo2Baseline - ecoCo2Emitted).toFixed(2)),
    co2SavingsPercent: Math.min(97, Math.max(60, Math.round(((carCo2Baseline - ecoCo2Emitted) / Math.max(0.4, carCo2Baseline)) * 100))),
    estimatedCostInr: ecoCostTotal,
    transfersCount: 1,
    primaryModes: ['bicycle', ecoMiddleMode, 'walking'],
    segments: ecoSegments,
    highlights: [
      `${Math.min(97, Math.round(((carCo2Baseline - ecoCo2Emitted) / Math.max(0.4, carCo2Baseline)) * 100))}% lower emissions than solo driving`,
      ecoMiddleMode === 'ferry'
        ? 'Uses zero-emission electric Water Metro corridor'
        : 'Solar-powered electric rail bypasses road traffic',
      'Active bicycle first-mile improves commuter health',
    ],
  };

  // 3. FASTEST: EV Ridepool + Express Metro
  const efficientSegments: TransitSegment[] = [
    {
      id: 'seg-eff-1',
      mode: 'ev_ridepool',
      modeLabel: 'EV Shared Ridepool',
      title: 'Shared Electric Cab Pickup',
      detail: `Doorstep EV pickup at ${cleanFrom} directly to express metro gate`,
      durationMinutes: 7,
      distanceKm: Number(Math.min(3.0, estimatedKm * 0.22).toFixed(1)),
      co2Grams: 50,
      badgeCode: 'C',
      colorVariant: 'blue',
      notes: '100% electric ride-pool fleet',
    },
    {
      id: 'seg-eff-2',
      mode: 'metro',
      modeLabel: profile.metroName,
      title: profile.metroName,
      detail: `Rapid elevated/underground rail corridor towards ${cleanTo}`,
      durationMinutes: Math.max(7, Math.round(metroMins * 0.92)),
      distanceKm: metroDist,
      co2Grams: Math.round(metroDist * 16 * pax),
      badgeCode: 'M',
      colorVariant: 'blue',
      notes: 'Guaranteed congestion-free transit every 4-6 mins',
    },
  ];

  const effTotalDuration = efficientSegments.reduce((acc, s) => acc + s.durationMinutes, 0);
  const effCo2Emitted = Number(
    (efficientSegments.reduce((acc, s) => acc + s.co2Grams, 0) / 1000).toFixed(2)
  );
  const effCostTotal = metroFarePerPax * pax + 55 * carsReplaced;

  const efficientOption: RouteOption = {
    id: `opt-eff-${Date.now()}`,
    priorityCategory: 'efficient',
    categoryLabel: 'Fastest',
    subtitle: 'Shortest total door-to-door transit time',
    isRecommended: false,
    durationMinutes: effTotalDuration,
    durationFormatted: `${effTotalDuration} min`,
    distanceKm: estimatedKm,
    co2EmittedKg: effCo2Emitted,
    co2SavedKg: Number(Math.max(0.3, carCo2Baseline - effCo2Emitted).toFixed(2)),
    co2SavingsPercent: Math.min(94, Math.max(55, Math.round(((carCo2Baseline - effCo2Emitted) / Math.max(0.4, carCo2Baseline)) * 100))),
    estimatedCostInr: effCostTotal,
    transfersCount: 1,
    primaryModes: ['ev_ridepool', 'metro'],
    segments: efficientSegments,
    highlights: [
      `Fastest option (${effTotalDuration} mins vs ${carDuration} mins in car)`,
      'EV pickup avoids sun/rain walking to station',
      'Dedicated rail corridor bypasses peak traffic',
    ],
  };

  // 4. CONVENIENT: Shared E-Auto Feeder + AC Metro / Direct Electric Bus
  const convenientSegments: TransitSegment[] = [
    {
      id: 'seg-conv-1',
      mode: 'ev_auto',
      modeLabel: 'Shared Electric Auto',
      title: 'Doorstep E-Auto / E-Rickshaw Feeder',
      detail: `Zero-wait pickup outside ${cleanFrom} to rapid transit concourse`,
      durationMinutes: 6,
      distanceKm: Number(Math.min(2.4, estimatedKm * 0.18).toFixed(1)),
      co2Grams: 40,
      badgeCode: 'E',
      colorVariant: 'purple',
    },
    {
      id: 'seg-conv-2',
      mode: 'metro',
      modeLabel: profile.metroName,
      title: `${profile.metroName} & Station Shuttle`,
      detail: `Air-conditioned rapid ride with escalator access towards ${cleanTo}`,
      durationMinutes: metroMins,
      distanceKm: metroDist,
      co2Grams: Math.round(metroDist * 16 * pax),
      badgeCode: 'M',
      colorVariant: 'purple',
    },
    {
      id: 'seg-conv-3',
      mode: 'ev_auto',
      modeLabel: 'Last-Mile E-Auto',
      title: 'Station Gate E-Auto Drop',
      detail: `Short last-mile e-auto drop right at ${cleanTo} entrance`,
      durationMinutes: 5,
      distanceKm: 1.0,
      co2Grams: 25,
      badgeCode: 'E',
      colorVariant: 'purple',
    },
  ];

  const convTotalDuration = convenientSegments.reduce((acc, s) => acc + s.durationMinutes, 0);
  const convCo2Emitted = Number(
    (convenientSegments.reduce((acc, s) => acc + s.co2Grams, 0) / 1000).toFixed(2)
  );
  const convCostTotal = metroFarePerPax * pax + 35 * Math.ceil(pax / 3);

  const convenientOption: RouteOption = {
    id: `opt-conv-${Date.now()}`,
    priorityCategory: 'convenient',
    categoryLabel: 'Convenient',
    subtitle: 'Door-to-door comfort with zero long walking legs',
    isRecommended: false,
    durationMinutes: convTotalDuration,
    durationFormatted: `${convTotalDuration} min`,
    distanceKm: estimatedKm,
    co2EmittedKg: convCo2Emitted,
    co2SavedKg: Number(Math.max(0.3, carCo2Baseline - convCo2Emitted).toFixed(2)),
    co2SavingsPercent: Math.min(92, Math.max(50, Math.round(((carCo2Baseline - convCo2Emitted) / Math.max(0.4, carCo2Baseline)) * 100))),
    estimatedCostInr: convCostTotal,
    transfersCount: 2,
    primaryModes: ['ev_auto', 'metro'],
    segments: convenientSegments,
    highlights: [
      'Minimal walking with e-auto pickups at both ends',
      'Air-conditioned transit ideal for warm or rainy weather',
      'Group-friendly e-auto capacity up to 3 per vehicle',
    ],
  };

  return {
    from: cleanFrom,
    to: cleanTo,
    resolvedFrom,
    resolvedTo,
    cityOrRegion: profile.cityName,
    distanceEstimateKm: estimatedKm,
    baselineSoloCarCo2Kg: carCo2Baseline,
    baselineSoloCarDurationMinutes: carDuration,
    baselineSoloCarCostInr: carFuelCost,
    routes: [cheapestOption, ecoOption, efficientOption, convenientOption],
    sustainabilityInsight: `Choosing the recommended Cheapest transit route for ${pax} passenger(s) costs only ₹${cheapestOption.estimatedCostInr} total and avoids ${cheapestOption.co2SavedKg} kg of CO2 compared to solo driving.`,
    timestamp: Date.now(),
    travelDate: params.travelDate,
    passengerCount: pax,
    departureTime: depWindow,
  };
}

function extractJsonObject(rawText: string): any | null {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Try extracting outermost {...}
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

export async function planSustainableRoute(params: PlanRouteParams): Promise<RoutePlanResult> {
  const { from, to } = params;
  const apiKey = process.env.GEMINI_API_KEY || process.env.CUSTOM_GEMINI_API_KEY;

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.warn('[Sustainable Transit Planner] GEMINI_API_KEY not configured, using smart Indian transit estimator');
    const fallback = await generateSmartFallbackRoutes(params);
    return await enrichWithWeather(fallback);
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const pax = Math.max(1, Number(params.passengerCount) || 1);
    const travelMetadataPrompt = `\nTRAVEL CONTEXT:\n- Target Date: ${params.travelDate || 'Today'}\n- Departure Time: ${params.departureTime || 'Now / Immediate'}\n- Passengers: ${pax} person(s). Scale total INR cost for ${pax} passenger(s) and group CO2 impact accordingly.`;

    const prompt = `You are a real-world Sustainable Transit Planning Specialist with comprehensive knowledge of India's transit infrastructure.
Use Google Search grounding to verify real transit routes, station names, Water Metro jetties, rail timings, and fares for:
- ORIGIN: "${from}"
- DESTINATION: "${to}"${travelMetadataPrompt}

CRITICAL FACTUAL AND GEOGRAPHICAL RULES:
1. ACCURATE CITY & DISTANCE DETECTION:
   - If ORIGIN and DESTINATION are in two different cities/towns (> 50 km apart, e.g. Delhi to Jaipur, Kochi to Chennai, Mumbai to Pune, Bengaluru to Chennai):
     DO NOT hallucinate an intra-city Metro rail! Prescribe Indian Railways (Vande Bharat Express, Shatabdi, Superfast Mail/Express, or EMU Suburban) or state intercity electric/AC express buses (e.g. KSRTC, MSRTC Shivneri, TNSTC, UPSRTC).
   - If in the same urban agglomeration (Delhi NCR, Mumbai MMR, Bengaluru, Hyderabad, Kolkata, Chennai, Pune, Ahmedabad, Kochi, etc.), use the ACTUAL operational transit networks of that city.
2. FACTUAL TRANSIT OPERATORS:
   - KOCHI: Kochi Metro Line 1 (Aluva to Tripunithura via Edappally/LuLu Mall, Palarivattom, Ernakulam South, Vyttila), Kochi Water Metro (Vyttila to Kakkanad Jetty, High Court to Fort Kochi), Kochi City Bus & Electric Feeder (NEVER prescribe KSRTC-SWIFT for local intra-city Kochi rides; Kochi Metro Pink Line to Kakkanad is still under construction).
   - BENGALURU: Namma Metro (Purple/Green Line) + BMTC Electric Vajra (never Karnataka KSRTC for intra-city).
   - MUMBAI: Western/Central/Harbour Local + Mumbai Metro + BEST Electric Bus.
   - DELHI NCR: DMRC Metro + DTC Electric Bus.
   - CHENNAI (Madras): CMRL Metro + Chennai Suburban/MRTS + MTC Electric Bus.
   - HYDERABAD: Hyderabad Metro + TSRTC Pushpak / City Electric Bus.
   - KOLKATA: Kolkata Metro (including underwater Green Line) + WBTC + Tram + Ferry.
3. EXACTLY FOUR DISTINCT OPTIONS IN THIS ORDER:
   - Option 1: priorityCategory "cheapest", categoryLabel "Cheapest", isRecommended true. Lowest INR fare public transit (city bus/rail).
   - Option 2: priorityCategory "eco_friendly", categoryLabel "Low Emission", isRecommended false. Minimum CO2 (Water Metro / Electric Metro + Cycle/Walk).
   - Option 3: priorityCategory "efficient", categoryLabel "Fastest", isRecommended false. Fastest door-to-door clean transit.
   - Option 4: priorityCategory "convenient", categoryLabel "Convenient", isRecommended false. Minimal walking with shared e-auto / AC transit.

Return ONLY raw valid JSON (no markdown code fences, no commentary) matching this exact schema:
{
  "resolvedFrom": "string",
  "resolvedTo": "string",
  "cityOrRegion": "string",
  "distanceEstimateKm": number,
  "baselineSoloCarCo2Kg": number,
  "baselineSoloCarDurationMinutes": number,
  "baselineSoloCarCostInr": number,
  "sustainabilityInsight": "string",
  "routes": [
    {
      "priorityCategory": "cheapest" | "eco_friendly" | "efficient" | "convenient",
      "categoryLabel": "Cheapest" | "Low Emission" | "Fastest" | "Convenient",
      "subtitle": "string",
      "isRecommended": boolean,
      "durationMinutes": number,
      "durationFormatted": "string",
      "distanceKm": number,
      "co2SavedKg": number,
      "co2EmittedKg": number,
      "co2SavingsPercent": number,
      "estimatedCostInr": number,
      "transfersCount": number,
      "primaryModes": ["bus" | "metro" | "train" | "bicycle" | "walking" | "ev_ridepool" | "ev_auto" | "ferry"],
      "highlights": ["string", "string", "string"],
      "segments": [
        {
          "mode": "bus" | "metro" | "train" | "bicycle" | "walking" | "ev_ridepool" | "ev_auto" | "ferry",
          "modeLabel": "string",
          "title": "string",
          "detail": "string",
          "durationMinutes": number,
          "distanceKm": number,
          "co2Grams": number,
          "badgeCode": "1 uppercase letter: M, B, T, W, C, E, S, or F",
          "colorVariant": "emerald" | "blue" | "amber" | "purple" | "cyan",
          "notes": "string"
        }
      ]
    }
  ]
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const rawText = response.text?.trim() || '';
    const parsed = extractJsonObject(rawText);

    if (!parsed || !Array.isArray(parsed.routes) || parsed.routes.length === 0) {
      throw new Error('Gemini returned empty or non-JSON route response');
    }

    const fullQuery = `${from} ${to} ${parsed.cityOrRegion || ''}`.toLowerCase();
    const isKochi =
      fullQuery.includes('kochi') ||
      fullQuery.includes('cochin') ||
      fullQuery.includes('ernakulam') ||
      fullQuery.includes('edappally') ||
      fullQuery.includes('infopark') ||
      fullQuery.includes('kakkanad');
    const isIntraCity = (Number(parsed.distanceEstimateKm) || 15) <= 35;

    const cleanTransitText = (text: string): string => {
      if (!text) return text;
      let str = text;
      str = str.replace(/\bcus_ksrtc\b/gi, 'KSRTC City Bus');
      str = str.replace(/\bbus_ksrtc\b/gi, 'KSRTC Bus');
      str = str.replace(/\brail_train\b/gi, 'Train');
      str = str.replace(/\btrain_rail\b/gi, 'Train');
      str = str.replace(/\bmetro_rail\b/gi, 'Metro');
      str = str.replace(/\bwalk_foot\b/gi, 'Walk');
      str = str.replace(/\bauto_rickshaw\b/gi, 'Auto Rickshaw');
      str = str.replace(/\bcab_car\b/gi, 'Shared Cab');

      if (isKochi || isIntraCity) {
        str = str.replace(/KSRTC[- ]?SWIFT/gi, 'Kochi City Bus (Private / KSRTC Ordinary)');
        str = str.replace(/KSRTC Swift Bus/gi, 'Kochi City Bus');
        str = str.replace(/\bSWIFT Bus\b/gi, 'City Bus');
      }

      if (isKochi) {
        str = str.replace(/Edappally to Kakkanad\/Infopark/gi, 'Edappally to Palarivattom (transfer to Feeder to Infopark)');
        str = str.replace(/Metro to Kakkanad\/Infopark/gi, 'Metro to Palarivattom + Feeder to Infopark');
        str = str.replace(/Kochi Metro.*?Infopark terminal/gi, 'Kochi Metro Line 1 to Palarivattom + Feeder to Infopark');
      }

      return str;
    };

    const sanitizeBadgeCode = (
      badge?: string,
      mode?: string,
      title?: string,
      label?: string
    ): string => {
      const combined = `${badge || ''} ${mode || ''} ${title || ''} ${label || ''}`.toLowerCase();
      if (combined.includes('water metro') || combined.includes('ferry') || combined.includes('boat'))
        return 'F';
      if (combined.includes('metro')) return 'M';
      if (combined.includes('train') || combined.includes('rail') || combined.includes('emu') || combined.includes('express'))
        return 'T';
      if (
        combined.includes('bus') ||
        combined.includes('ksrtc') ||
        combined.includes('bmtc') ||
        combined.includes('dtc') ||
        combined.includes('best') ||
        combined.includes('mtc') ||
        combined.includes('cus')
      )
        return 'B';
      if (combined.includes('cycle') || combined.includes('bike') || combined.includes('pedal'))
        return 'S';
      if (combined.includes('rickshaw') || combined.includes('auto') || combined.includes('erick'))
        return 'E';
      if (combined.includes('car') || combined.includes('cab') || combined.includes('pool') || combined.includes('taxi'))
        return 'C';
      if (combined.includes('walk') || combined.includes('foot') || combined.includes('pedestrian'))
        return 'W';

      if (badge && badge.trim().length === 1 && /^[A-Z0-9]$/i.test(badge.trim())) {
        return badge.trim().toUpperCase();
      }
      return 'B';
    };

    const cheapestIdx = (parsed.routes || []).findIndex(
      (r: any) => r.priorityCategory === 'cheapest'
    );

    const routes: RouteOption[] = (parsed.routes || []).map((r: any, idx: number) => {
      const isCheapest = r.priorityCategory === 'cheapest' || (cheapestIdx === -1 && idx === 0);
      return {
        id: `opt-${r.priorityCategory || idx}-${Date.now()}`,
        priorityCategory: r.priorityCategory || (idx === 0 ? 'cheapest' : 'eco_friendly'),
        categoryLabel: cleanTransitText(
          r.categoryLabel?.toLowerCase() === 'efficient'
            ? 'Fastest'
            : r.categoryLabel ||
              (isCheapest
                ? 'Cheapest'
                : r.priorityCategory === 'eco_friendly'
                ? 'Low Emission'
                : r.priorityCategory === 'efficient'
                ? 'Fastest'
                : r.priorityCategory === 'convenient'
                ? 'Convenient'
                : 'Alternative Route')
        ),
        subtitle: cleanTransitText(r.subtitle || 'Optimized multimodal transit route'),
        isRecommended: isCheapest,
        durationMinutes: Number(r.durationMinutes) || 30,
        durationFormatted: r.durationFormatted || `${r.durationMinutes || 30} min`,
        distanceKm: Number(r.distanceKm) || Number(parsed.distanceEstimateKm) || 12,
        co2SavedKg: Number(r.co2SavedKg) || 1.8,
        co2EmittedKg: Number(r.co2EmittedKg) || 0.3,
        co2SavingsPercent: Number(r.co2SavingsPercent) || 85,
        estimatedCostInr: Number(r.estimatedCostInr) || 20,
        transfersCount: Number(r.transfersCount) || 1,
        primaryModes: (r.primaryModes as TransportMode[]) || ['bus', 'metro'],
        highlights: Array.isArray(r.highlights)
          ? r.highlights.map((h: string) => cleanTransitText(h))
          : ['Most economical fare', 'Low emissions shared transit'],
        segments: (r.segments || []).map((s: any, segIdx: number) => ({
          id: `seg-${segIdx}-${Date.now()}`,
          mode: (s.mode as TransportMode) || 'bus',
          modeLabel: cleanTransitText(s.modeLabel || 'Transit'),
          title: cleanTransitText(s.title || 'Transit Segment'),
          detail: cleanTransitText(s.detail || ''),
          durationMinutes: Number(s.durationMinutes) || 10,
          distanceKm: Number(s.distanceKm) || 2,
          co2Grams: Number(s.co2Grams) || 0,
          badgeCode: sanitizeBadgeCode(s.badgeCode, s.mode, s.title, s.modeLabel),
          colorVariant: s.colorVariant || 'amber',
          notes: s.notes ? cleanTransitText(s.notes) : undefined,
        })),
      };
    });

    // Order strictly: Cheapest -> Low Emission (eco_friendly) -> Fastest (efficient) -> Convenient
    const priorityOrder: Record<string, number> = {
      cheapest: 0,
      eco_friendly: 1,
      efficient: 2,
      convenient: 3,
    };
    routes.sort(
      (a, b) => (priorityOrder[a.priorityCategory] ?? 9) - (priorityOrder[b.priorityCategory] ?? 9)
    );

    if (routes.length > 0) {
      routes[0].isRecommended = true;
      for (let i = 1; i < routes.length; i++) {
        routes[i].isRecommended = false;
      }
    }

    return await enrichWithWeather({
      from,
      to,
      resolvedFrom: parsed.resolvedFrom || from,
      resolvedTo: parsed.resolvedTo || to,
      cityOrRegion: parsed.cityOrRegion || 'India Transit Region',
      distanceEstimateKm: Number(parsed.distanceEstimateKm) || 12,
      baselineSoloCarCo2Kg: Number(parsed.baselineSoloCarCo2Kg) || 2.4,
      baselineSoloCarDurationMinutes: Number(parsed.baselineSoloCarDurationMinutes) || 45,
      baselineSoloCarCostInr: Number(parsed.baselineSoloCarCostInr) || 150,
      routes,
      sustainabilityInsight:
        parsed.sustainabilityInsight ||
        `The recommended Cheapest transit route maximizes commuter budget savings while substantially reducing carbon footprint compared to solo driving.`,
      timestamp: Date.now(),
      travelDate: params.travelDate,
      passengerCount: params.passengerCount,
      departureTime: params.departureTime,
    });
  } catch (err) {
    console.warn('[Sustainable Transit Planner] Falling back to smart Indian transit estimator:', err);
    const fallback = await generateSmartFallbackRoutes(params);
    return await enrichWithWeather(fallback);
  }
}
