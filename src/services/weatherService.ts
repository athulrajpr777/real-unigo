import type { WeatherCondition } from '../types.ts';

/**
 * Client-side Weather & Geocoding Service for UniGo using Open-Meteo & Photon APIs.
 */

export interface SimpleWeatherData {
  temperature: number; // in °C
  conditionText: string; // Accurate human-readable condition
  weatherCode: number; // Effective WMO code
  isDay?: boolean;
  apparentTemperature?: number;
  precipitation?: number;
  humidity?: number;
  windSpeed?: number;
  cloudCover?: number;
  latitude?: number;
  longitude?: number;
  locationName?: string;
}

export interface OpenMeteoCurrentRaw {
  temperature_2m: number;
  relative_humidity_2m?: number;
  apparent_temperature?: number;
  is_day?: number;
  precipitation?: number;
  rain?: number;
  showers?: number;
  snowfall?: number;
  weather_code?: number;
  cloud_cover?: number;
  wind_speed_10m?: number;
}

export interface AccurateConditionResult {
  conditionText: string;
  effectiveCode: number;
  isDay: boolean;
  cloudCover: number;
  precipitation: number;
}

export function determineAccurateWeatherCondition(raw: OpenMeteoCurrentRaw): AccurateConditionResult {
  const isDay = raw.is_day === 1;
  const rawCode = Number(raw.weather_code ?? 0);
  const cloudCover = Number(raw.cloud_cover ?? 0);
  const precip = Number(raw.precipitation ?? 0);
  const rain = Number(raw.rain ?? 0);
  const showers = Number(raw.showers ?? 0);
  const snowfall = Number(raw.snowfall ?? 0);
  const windSpeed = Number(raw.wind_speed_10m ?? 0);
  const humidity = Number(raw.relative_humidity_2m ?? 0);

  // 1. Snow / Winter Conditions
  if (snowfall > 0 || (rawCode >= 71 && rawCode <= 77) || rawCode === 85 || rawCode === 86) {
    if (snowfall >= 2.0 || rawCode === 75 || rawCode === 86) {
      return { conditionText: 'Heavy Snow', effectiveCode: 75, isDay, cloudCover, precipitation: precip };
    }
    if (snowfall >= 0.5 || rawCode === 73) {
      return { conditionText: 'Snow', effectiveCode: 73, isDay, cloudCover, precipitation: precip };
    }
    return { conditionText: 'Light Snow', effectiveCode: 71, isDay, cloudCover, precipitation: precip };
  }

  // 2. Severe Thunderstorms & Hail
  if (rawCode === 96 || rawCode === 99) {
    return { conditionText: 'Thunderstorm with Hail', effectiveCode: rawCode, isDay, cloudCover, precipitation: precip };
  }

  // 3. Thunderstorm Evaluation (Filtering out false CAPE thunderstorm flags when precipitation is 0)
  if (rawCode === 95) {
    if (precip >= 3.0 || rain >= 3.0 || showers >= 3.0) {
      return { conditionText: 'Thunderstorm with Heavy Rain', effectiveCode: 95, isDay, cloudCover, precipitation: precip };
    }
    if (precip >= 0.6 || rain >= 0.6 || showers >= 0.6) {
      return { conditionText: 'Thunderstorm', effectiveCode: 95, isDay, cloudCover, precipitation: precip };
    }
    if (precip > 0.1 || rain > 0.1 || showers > 0.1) {
      return { conditionText: 'Scattered Thunderstorms', effectiveCode: 95, isDay, cloudCover, precipitation: precip };
    }

    if (cloudCover >= 85) {
      return { conditionText: 'Overcast', effectiveCode: 3, isDay, cloudCover, precipitation: precip };
    }
    if (cloudCover >= 70) {
      return { conditionText: 'Mostly Cloudy', effectiveCode: 3, isDay, cloudCover, precipitation: precip };
    }
    if (cloudCover >= 30) {
      return { conditionText: isDay ? 'Partly Sunny' : 'Partly Cloudy', effectiveCode: 2, isDay, cloudCover, precipitation: precip };
    }
    if (cloudCover >= 12) {
      return { conditionText: isDay ? 'Mostly Sunny' : 'Mainly Clear', effectiveCode: 1, isDay, cloudCover, precipitation: precip };
    }
    return { conditionText: isDay ? 'Sunny' : 'Clear Sky', effectiveCode: 0, isDay, cloudCover, precipitation: precip };
  }

  // 4. Active Rain & Showers
  const totalRain = Math.max(precip, rain + showers);
  if (totalRain >= 4.0 || rawCode === 65 || rawCode === 82) {
    return { conditionText: 'Heavy Rain', effectiveCode: 65, isDay, cloudCover, precipitation: precip };
  }
  if (totalRain >= 1.0 || rawCode === 63 || rawCode === 81) {
    if (showers > rain) {
      return { conditionText: 'Rain Showers', effectiveCode: 81, isDay, cloudCover, precipitation: precip };
    }
    return { conditionText: 'Rain', effectiveCode: 63, isDay, cloudCover, precipitation: precip };
  }
  if (totalRain >= 0.2 || rawCode === 61 || rawCode === 80) {
    if (showers > rain) {
      return { conditionText: 'Light Showers', effectiveCode: 80, isDay, cloudCover, precipitation: precip };
    }
    return { conditionText: 'Light Rain', effectiveCode: 61, isDay, cloudCover, precipitation: precip };
  }
  if (totalRain > 0.05 || (rawCode >= 51 && rawCode <= 57)) {
    return { conditionText: 'Drizzle', effectiveCode: 51, isDay, cloudCover, precipitation: precip };
  }

  // 5. Fog / Mist / Haze
  if (rawCode === 45 || rawCode === 48) {
    return { conditionText: 'Fog', effectiveCode: 45, isDay, cloudCover, precipitation: precip };
  }
  if (humidity >= 85 && windSpeed <= 8 && cloudCover < 50) {
    return { conditionText: isDay ? 'Hazy Sunshine' : 'Haze', effectiveCode: 45, isDay, cloudCover, precipitation: precip };
  }

  // 6. Non-precipitating sky conditions
  if (cloudCover >= 85 || rawCode === 3) {
    return { conditionText: 'Overcast', effectiveCode: 3, isDay, cloudCover, precipitation: precip };
  }
  if (cloudCover >= 70) {
    return { conditionText: 'Mostly Cloudy', effectiveCode: 3, isDay, cloudCover, precipitation: precip };
  }
  if (cloudCover >= 30 || rawCode === 2) {
    return { conditionText: isDay ? 'Partly Sunny' : 'Partly Cloudy', effectiveCode: 2, isDay, cloudCover, precipitation: precip };
  }
  if (cloudCover >= 12 || rawCode === 1) {
    return { conditionText: isDay ? 'Mostly Sunny' : 'Mainly Clear', effectiveCode: 1, isDay, cloudCover, precipitation: precip };
  }

  return {
    conditionText: isDay ? 'Sunny' : 'Clear Sky',
    effectiveCode: 0,
    isDay,
    cloudCover,
    precipitation: precip,
  };
}

export function getWeatherConditionFromCode(code: number, isDay: boolean = true): string {
  switch (code) {
    case 0:
      return isDay ? 'Sunny' : 'Clear Sky';
    case 1:
      return isDay ? 'Mostly Sunny' : 'Mainly Clear';
    case 2:
      return isDay ? 'Partly Sunny' : 'Partly Cloudy';
    case 3:
      return 'Overcast';
    case 45:
    case 48:
      return 'Fog';
    case 51:
    case 53:
    case 55:
      return 'Drizzle';
    case 56:
    case 57:
      return 'Freezing Drizzle';
    case 61:
    case 63:
    case 65:
      return 'Rain';
    case 66:
    case 67:
      return 'Freezing Rain';
    case 71:
    case 73:
    case 75:
      return 'Snow';
    case 77:
      return 'Snow Grains';
    case 80:
    case 81:
    case 82:
      return 'Rain Showers';
    case 85:
    case 86:
      return 'Snow Showers';
    case 95:
      return 'Thunderstorm';
    case 96:
    case 99:
      return 'Thunderstorm with Hail';
    default:
      return isDay ? 'Sunny' : 'Clear';
  }
}

export function getWeatherIconCategory(
  code: number
): 'clear' | 'partly-cloudy' | 'cloudy' | 'rain' | 'drizzle' | 'thunderstorm' | 'snow' | 'fog' {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'thunderstorm';
  return 'clear';
}

export async function fetchCurrentWeatherFromOpenMeteo(
  latitude: number,
  longitude: number,
  locationName?: string
): Promise<SimpleWeatherData> {
  const roundedLat = Math.round(latitude * 10000) / 10000;
  const roundedLon = Math.round(longitude * 10000) / 10000;

  const endpoint = `https://api.open-meteo.com/v1/forecast?latitude=${roundedLat}&longitude=${roundedLon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m&timezone=auto`;

  const response = await fetch(endpoint, {
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Open-Meteo API returned status ${response.status}: ${response.statusText}`);
  }

  const data = await response.json();

  if (!data?.current || typeof data.current.temperature_2m === 'undefined') {
    throw new Error('Invalid Open-Meteo response format: missing current weather data');
  }

  const raw = data.current;
  const rawTemp = Number(raw.temperature_2m);
  const accurate = determineAccurateWeatherCondition(raw);
  const temperature = Math.round(rawTemp * 10) / 10;

  return {
    temperature,
    conditionText: accurate.conditionText,
    weatherCode: accurate.effectiveCode,
    isDay: accurate.isDay,
    apparentTemperature: raw.apparent_temperature != null ? Math.round(Number(raw.apparent_temperature) * 10) / 10 : undefined,
    precipitation: raw.precipitation != null ? Number(raw.precipitation) : undefined,
    humidity: raw.relative_humidity_2m != null ? Number(raw.relative_humidity_2m) : undefined,
    windSpeed: raw.wind_speed_10m != null ? Math.round(Number(raw.wind_speed_10m) * 10) / 10 : undefined,
    cloudCover: accurate.cloudCover,
    latitude: roundedLat,
    longitude: roundedLon,
    locationName,
  };
}

// Comprehensive Indian landmark, transit hub, and neighborhood centroid database
const KNOWN_INDIAN_LOCATIONS: Record<string, { lat: number; lon: number; name: string }> = {
  // Delhi NCR
  'delhi': { lat: 28.6139, lon: 77.209, name: 'Delhi NCR' },
  'new delhi': { lat: 28.6139, lon: 77.209, name: 'New Delhi' },
  'hauz khas': { lat: 28.5494, lon: 77.2001, name: 'Hauz Khas, South Delhi' },
  'connaught place': { lat: 28.6328, lon: 77.2197, name: 'Connaught Place (Rajiv Chowk), New Delhi' },
  'rajiv chowk': { lat: 28.6328, lon: 77.2197, name: 'Connaught Place (Rajiv Chowk), New Delhi' },
  'new delhi railway station': { lat: 28.6427, lon: 77.2205, name: 'New Delhi Railway Station (NDLS)' },
  'ndls': { lat: 28.6427, lon: 77.2205, name: 'New Delhi Railway Station (NDLS)' },
  'delhi airport': { lat: 28.5562, lon: 77.1000, name: 'Indira Gandhi International Airport (DEL)' },
  'igi airport': { lat: 28.5562, lon: 77.1000, name: 'Indira Gandhi International Airport (DEL)' },
  'cyber hub': { lat: 28.4952, lon: 77.0890, name: 'Cyber Hub, Gurugram' },
  'cyber city': { lat: 28.4952, lon: 77.0890, name: 'Cyber City, Gurugram' },
  'gurugram': { lat: 28.4595, lon: 77.0266, name: 'Gurugram, Haryana' },
  'gurgaon': { lat: 28.4595, lon: 77.0266, name: 'Gurugram, Haryana' },
  'noida sector 62': { lat: 28.6256, lon: 77.3653, name: 'Sector 62, Noida' },
  'noida sector 18': { lat: 28.5708, lon: 77.3261, name: 'Sector 18 (Atta Market), Noida' },
  'noida': { lat: 28.5355, lon: 77.391, name: 'Noida, Uttar Pradesh' },
  'india gate': { lat: 28.6129, lon: 77.2295, name: 'India Gate, New Delhi' },
  'chandni chowk': { lat: 28.6560, lon: 77.2307, name: 'Chandni Chowk, Old Delhi' },
  'saket': { lat: 28.5284, lon: 77.2185, name: 'Saket, South Delhi' },
  'anand vihar': { lat: 28.6468, lon: 77.3156, name: 'Anand Vihar ISBT & Terminal, Delhi' },
  'dwarka': { lat: 28.5921, lon: 77.0460, name: 'Dwarka, South West Delhi' },
  'kashmere gate': { lat: 28.6675, lon: 77.2285, name: 'Kashmere Gate ISBT, Delhi' },
  'nehru place': { lat: 28.5491, lon: 77.2528, name: 'Nehru Place, South Delhi' },
  'karol bagh': { lat: 28.6514, lon: 77.1907, name: 'Karol Bagh, Central Delhi' },

  // Mumbai & MMR
  'mumbai': { lat: 19.076, lon: 72.8777, name: 'Mumbai, Maharashtra' },
  'marine drive': { lat: 18.9432, lon: 72.8230, name: 'Marine Drive & Nariman Point, Mumbai' },
  'nariman point': { lat: 18.9265, lon: 72.8228, name: 'Nariman Point, South Mumbai' },
  'churchgate': { lat: 18.9322, lon: 72.8264, name: 'Churchgate, South Mumbai' },
  'csmt': { lat: 18.9398, lon: 72.8355, name: 'Chhatrapati Shivaji Maharaj Terminus (CSMT)' },
  'cst': { lat: 18.9398, lon: 72.8355, name: 'Chhatrapati Shivaji Maharaj Terminus (CSMT)' },
  'bandra': { lat: 19.0596, lon: 72.8295, name: 'Bandra West, Mumbai' },
  'bandra west': { lat: 19.0596, lon: 72.8295, name: 'Bandra West, Mumbai' },
  'bandra kurla complex': { lat: 19.0662, lon: 72.8688, name: 'Bandra Kurla Complex (BKC), Mumbai' },
  'bkc': { lat: 19.0662, lon: 72.8688, name: 'Bandra Kurla Complex (BKC), Mumbai' },
  'dadar': { lat: 19.0178, lon: 72.8478, name: 'Dadar Central & Western Interchange, Mumbai' },
  'andheri': { lat: 19.1197, lon: 72.8464, name: 'Andheri Metro & Station, Mumbai' },
  'mumbai airport': { lat: 19.0896, lon: 72.8656, name: 'Chhatrapati Shivaji Maharaj Airport (BOM)' },
  'bom airport': { lat: 19.0896, lon: 72.8656, name: 'Chhatrapati Shivaji Maharaj Airport (BOM)' },
  'powai': { lat: 19.1245, lon: 72.9051, name: 'Powai (Hiranandani & IIT Bombay), Mumbai' },
  'colaba': { lat: 18.9220, lon: 72.8347, name: 'Colaba & Gateway of India, Mumbai' },
  'gateway of india': { lat: 18.9220, lon: 72.8347, name: 'Gateway of India, Colaba, Mumbai' },
  'lower parel': { lat: 18.9953, lon: 72.8302, name: 'Lower Parel Financial District, Mumbai' },
  'juhu': { lat: 19.0988, lon: 72.8264, name: 'Juhu Beach & Vile Parle, Mumbai' },
  'thane': { lat: 19.2183, lon: 72.9781, name: 'Thane, MMR' },
  'navi mumbai': { lat: 19.0330, lon: 73.0297, name: 'Navi Mumbai, Maharashtra' },
  'vashi': { lat: 19.0771, lon: 72.9986, name: 'Vashi, Navi Mumbai' },
  'borivali': { lat: 19.2288, lon: 72.8541, name: 'Borivali, Western Mumbai' },
  'ghatkopar': { lat: 19.0856, lon: 72.9082, name: 'Ghatkopar Metro Interchange, Mumbai' },

  // Bengaluru
  'bengaluru': { lat: 12.9716, lon: 77.5946, name: 'Bengaluru, Karnataka' },
  'bangalore': { lat: 12.9716, lon: 77.5946, name: 'Bengaluru, Karnataka' },
  'majestic': { lat: 12.9779, lon: 77.5724, name: 'Majestic (Kempegowda Interchange), Bengaluru' },
  'koramangala': { lat: 12.9352, lon: 77.6245, name: 'Koramangala, Bengaluru' },
  'indiranagar': { lat: 12.9784, lon: 77.6408, name: 'Indiranagar 100ft Road, Bengaluru' },
  'whitefield': { lat: 12.9698, lon: 77.7500, name: 'Whitefield (ITPL), Bengaluru' },
  'electronic city': { lat: 12.8452, lon: 77.6602, name: 'Electronic City, Bengaluru' },
  'mg road': { lat: 12.9756, lon: 77.6097, name: 'MG Road & Church Street, Bengaluru' },
  'church street': { lat: 12.9756, lon: 77.6097, name: 'Church Street, Bengaluru' },
  'bengaluru airport': { lat: 13.1986, lon: 77.7066, name: 'Kempegowda International Airport (BLR)' },
  'blr airport': { lat: 13.1986, lon: 77.7066, name: 'Kempegowda International Airport (BLR)' },
  'hsr layout': { lat: 12.9121, lon: 77.6446, name: 'HSR Layout, Bengaluru' },
  'bellandur': { lat: 12.9304, lon: 77.6784, name: 'Bellandur & ORR IT Corridor, Bengaluru' },
  'jayanagar': { lat: 12.9308, lon: 77.5838, name: 'Jayanagar, South Bengaluru' },
  'malleshwaram': { lat: 13.0031, lon: 77.5702, name: 'Malleshwaram, Bengaluru' },
  'hebbal': { lat: 13.0358, lon: 77.5970, name: 'Hebbal Flyover & Outer Ring Road, Bengaluru' },

  // Kochi & Kerala
  'kochi': { lat: 9.9312, lon: 76.2673, name: 'Kochi, Kerala' },
  'cochin': { lat: 9.9312, lon: 76.2673, name: 'Kochi, Kerala' },
  'ernakulam': { lat: 9.9816, lon: 76.2999, name: 'Ernakulam, Kochi' },
  'ernakulam junction': { lat: 9.9688, lon: 76.2892, name: 'Ernakulam Junction (South), Kochi' },
  'ernakulam south': { lat: 9.9688, lon: 76.2892, name: 'Ernakulam South (Junction) Station, Kochi' },
  'ernakulam town': { lat: 9.9922, lon: 76.2885, name: 'Ernakulam Town (North), Kochi' },
  'ernakulam north': { lat: 9.9922, lon: 76.2885, name: 'Ernakulam North (Town) Station, Kochi' },
  'fort kochi': { lat: 9.9658, lon: 76.2421, name: 'Fort Kochi Heritage Zone, Kochi' },
  'marine drive kochi': { lat: 9.9806, lon: 76.2758, name: 'Marine Drive & Rainbow Bridge, Kochi' },
  'edappally': { lat: 10.0261, lon: 76.3086, name: 'Edappally Metro Hub (Lulu), Kochi' },
  'lulu mall': { lat: 10.0271, lon: 76.3081, name: 'Lulu Mall Kochi (Edappally)' },
  'kakkanad': { lat: 10.0159, lon: 76.3634, name: 'Kakkanad & Infopark IT Hub, Kochi' },
  'infopark': { lat: 10.0102, lon: 76.3616, name: 'Infopark Kochi (Phase 1 & 2)' },
  'vyttila': { lat: 9.9682, lon: 76.3214, name: 'Vyttila Integrated Mobility Hub, Kochi' },
  'tripunithura': { lat: 9.9489, lon: 76.3469, name: 'Tripunithura Metro & Rail, Kochi' },
  'thripunithura': { lat: 9.9489, lon: 76.3469, name: 'Thripunithura Metro & Rail, Kochi' },
  'aluva': { lat: 10.1076, lon: 76.3534, name: 'Aluva Metro Terminal & Riverbank, Kochi' },
  'cochin international airport': { lat: 10.1518, lon: 76.4019, name: 'Cochin International Airport (COK)' },
  'cochin airport': { lat: 10.1518, lon: 76.4019, name: 'Cochin International Airport (COK)' },
  'cok airport': { lat: 10.1518, lon: 76.4019, name: 'Cochin International Airport (COK)' },
  'thiruvananthapuram': { lat: 8.5241, lon: 76.9366, name: 'Thiruvananthapuram, Kerala' },
  'trivandrum': { lat: 8.5241, lon: 76.9366, name: 'Thiruvananthapuram, Kerala' },
  'kozhikode': { lat: 11.2588, lon: 75.7804, name: 'Kozhikode (Calicut), Kerala' },
  'munnar': { lat: 10.0889, lon: 77.0595, name: 'Munnar, Kerala' },

  // Hyderabad
  'hyderabad': { lat: 17.385, lon: 78.4867, name: 'Hyderabad, Telangana' },
  'hitec city': { lat: 17.4474, lon: 78.3762, name: 'Hitec City & Cyber Towers, Hyderabad' },
  'gachibowli': { lat: 17.4401, lon: 78.3489, name: 'Gachibowli Stadium & IT Corridor, Hyderabad' },
  'secunderabad': { lat: 17.4399, lon: 78.4983, name: 'Secunderabad Junction, Hyderabad' },
  'charminar': { lat: 17.3616, lon: 78.4747, name: 'Charminar & Old City, Hyderabad' },
  'banjara hills': { lat: 17.4156, lon: 78.4350, name: 'Banjara Hills, Hyderabad' },
  'jubilee hills': { lat: 17.4319, lon: 78.4073, name: 'Jubilee Hills, Hyderabad' },
  'hyderabad airport': { lat: 17.2403, lon: 78.4294, name: 'Rajiv Gandhi International Airport (HYD)' },

  // Chennai (Madras)
  'chennai': { lat: 13.0827, lon: 80.2707, name: 'Chennai (Madras), Tamil Nadu' },
  'madras': { lat: 13.0827, lon: 80.2707, name: 'Chennai (Madras), Tamil Nadu' },
  'chennai central': { lat: 13.0823, lon: 80.2755, name: 'Puratchi Thalaivar Dr. MGR Central (MAS), Chennai' },
  'chennai egmore': { lat: 13.0792, lon: 80.2612, name: 'Chennai Egmore Station, Chennai' },
  't nagar': { lat: 13.0418, lon: 80.2340, name: 'T. Nagar (Thyagaraya Nagar), Chennai' },
  'adyar': { lat: 13.0012, lon: 80.2565, name: 'Adyar & Besant Nagar, Chennai' },
  'anna nagar': { lat: 13.0850, lon: 80.2101, name: 'Anna Nagar, Chennai' },
  'tambaram': { lat: 12.9249, lon: 80.1000, name: 'Tambaram, Chennai' },
  'guindy': { lat: 13.0067, lon: 80.2126, name: 'Guindy Multimodal Hub, Chennai' },
  'omr': { lat: 12.9352, lon: 80.2355, name: 'Old Mahabalipuram Road (OMR IT Expressway), Chennai' },
  'chennai airport': { lat: 12.9941, lon: 80.1709, name: 'Chennai International Airport (MAA)' },
  'marina beach': { lat: 13.0544, lon: 80.2825, name: 'Marina Beach & Santhome, Chennai' },
  'coimbatore': { lat: 11.0168, lon: 76.9558, name: 'Coimbatore, Tamil Nadu' },
  'pondicherry': { lat: 11.9416, lon: 79.8083, name: 'Puducherry (Pondicherry)' },
  'puducherry': { lat: 11.9416, lon: 79.8083, name: 'Puducherry (Pondicherry)' },

  // Kolkata
  'kolkata': { lat: 22.5726, lon: 88.3639, name: 'Kolkata, West Bengal' },
  'howrah': { lat: 22.5857, lon: 88.3426, name: 'Howrah Junction & Underwater Metro, Kolkata' },
  'sealdah': { lat: 22.5675, lon: 88.3712, name: 'Sealdah Station & Metro Hub, Kolkata' },
  'park street': { lat: 22.5535, lon: 88.3518, name: 'Park Street & Chowringhee, Kolkata' },
  'salt lake sector v': { lat: 22.5760, lon: 88.4344, name: 'Salt Lake Sector V IT Hub, Kolkata' },
  'salt lake': { lat: 22.5855, lon: 88.4126, name: 'Salt Lake (Bidhannagar), Kolkata' },
  'kolkata airport': { lat: 22.6547, lon: 88.4467, name: 'Netaji Subhash Chandra Bose Airport (CCU)' },

  // Pune
  'pune': { lat: 18.5204, lon: 73.8567, name: 'Pune, Maharashtra' },
  'pune junction': { lat: 18.5284, lon: 73.8744, name: 'Pune Junction Railway Station' },
  'shivajinagar': { lat: 18.5314, lon: 73.8526, name: 'Shivajinagar Metro & Station, Pune' },
  'hinjewadi': { lat: 18.5913, lon: 73.7389, name: 'Hinjewadi Rajiv Gandhi Infotech Park, Pune' },
  'koregaon park': { lat: 18.5362, lon: 73.8938, name: 'Koregaon Park, Pune' },
  'pune airport': { lat: 18.5822, lon: 73.9197, name: 'Pune International Airport (PNQ)' },

  // Additional Cities
  'faridabad': { lat: 28.4089, lon: 77.3178, name: 'Faridabad, Haryana' },
  'ghaziabad': { lat: 28.6692, lon: 77.4538, name: 'Ghaziabad, Uttar Pradesh' },
  'ahmedabad': { lat: 23.0225, lon: 72.5714, name: 'Ahmedabad, Gujarat' },
  'jaipur': { lat: 26.9124, lon: 75.7873, name: 'Jaipur, Rajasthan' },
  'chandigarh': { lat: 30.7333, lon: 76.7794, name: 'Chandigarh' },
  'lucknow': { lat: 26.8467, lon: 80.9462, name: 'Lucknow, Uttar Pradesh' },
  'kanpur': { lat: 26.4499, lon: 80.3319, name: 'Kanpur, Uttar Pradesh' },
  'nagpur': { lat: 21.1458, lon: 79.0882, name: 'Nagpur, Maharashtra' },
  'varanasi': { lat: 25.3176, lon: 82.9739, name: 'Varanasi, Uttar Pradesh' },
  'goa': { lat: 15.2993, lon: 74.1240, name: 'Goa' },
  'panaji': { lat: 15.4909, lon: 73.8278, name: 'Panaji, Goa' },
  'mysuru': { lat: 12.2958, lon: 76.6394, name: 'Mysuru, Karnataka' },
  'mysore': { lat: 12.2958, lon: 76.6394, name: 'Mysuru, Karnataka' },
  'guwahati': { lat: 26.1445, lon: 91.7362, name: 'Guwahati, Assam' },
  'indore': { lat: 22.7196, lon: 75.8577, name: 'Indore, Madhya Pradesh' },
  'bhopal': { lat: 23.2599, lon: 77.4126, name: 'Bhopal, Madhya Pradesh' },
  'bhubaneswar': { lat: 20.2961, lon: 85.8245, name: 'Bhubaneswar, Odisha' },
  'patna': { lat: 25.5941, lon: 85.1376, name: 'Patna, Bihar' },
  'surat': { lat: 21.1702, lon: 72.8311, name: 'Surat, Gujarat' },
  'vadodara': { lat: 22.3072, lon: 73.1812, name: 'Vadodara, Gujarat' },
  'visakhapatnam': { lat: 17.6868, lon: 83.2185, name: 'Visakhapatnam, Andhra Pradesh' },
  'vizag': { lat: 17.6868, lon: 83.2185, name: 'Visakhapatnam, Andhra Pradesh' },
  'agra': { lat: 27.1767, lon: 78.0081, name: 'Agra, Uttar Pradesh' },
  'amritsar': { lat: 31.6340, lon: 74.8723, name: 'Amritsar, Punjab' },
  'ludhiana': { lat: 30.9010, lon: 75.8573, name: 'Ludhiana, Punjab' },
  'nashik': { lat: 19.9975, lon: 73.7898, name: 'Nashik, Maharashtra' },
  'rajkot': { lat: 22.3039, lon: 70.8022, name: 'Rajkot, Gujarat' },
  'prayagraj': { lat: 25.4358, lon: 81.8463, name: 'Prayagraj (Allahabad), Uttar Pradesh' },
  'allahabad': { lat: 25.4358, lon: 81.8463, name: 'Prayagraj (Allahabad), Uttar Pradesh' },
  'ranchi': { lat: 23.3441, lon: 85.3096, name: 'Ranchi, Jharkhand' },
  'jodhpur': { lat: 26.2389, lon: 73.0243, name: 'Jodhpur, Rajasthan' },
  'madurai': { lat: 9.9252, lon: 78.1198, name: 'Madurai, Tamil Nadu' },
  'raipur': { lat: 21.2514, lon: 81.6296, name: 'Raipur, Chhattisgarh' },
  'kota': { lat: 25.2138, lon: 75.8648, name: 'Kota, Rajasthan' },
  'dehradun': { lat: 30.3165, lon: 78.0322, name: 'Dehradun, Uttarakhand' },
  'shimla': { lat: 31.1048, lon: 77.1734, name: 'Shimla, Himachal Pradesh' },
  'mangaluru': { lat: 12.9141, lon: 74.8560, name: 'Mangaluru, Karnataka' },
  'mangalore': { lat: 12.9141, lon: 74.8560, name: 'Mangaluru, Karnataka' },
  'srinagar': { lat: 34.0837, lon: 74.7973, name: 'Srinagar, Jammu and Kashmir' },
  'vijayawada': { lat: 16.5062, lon: 80.6480, name: 'Vijayawada, Andhra Pradesh' },
  'thrissur': { lat: 10.5276, lon: 76.2144, name: 'Thrissur, Kerala' },
};

const INDIAN_CITY_CONTEXTS: { key: string; lat: number; lon: number; name: string }[] = [
  { key: 'delhi', lat: 28.6139, lon: 77.209, name: 'Delhi NCR' },
  { key: 'mumbai', lat: 19.076, lon: 72.8777, name: 'Mumbai' },
  { key: 'bengaluru', lat: 12.9716, lon: 77.5946, name: 'Bengaluru' },
  { key: 'bangalore', lat: 12.9716, lon: 77.5946, name: 'Bengaluru' },
  { key: 'kochi', lat: 9.9312, lon: 76.2673, name: 'Kochi' },
  { key: 'cochin', lat: 9.9312, lon: 76.2673, name: 'Kochi' },
  { key: 'ernakulam', lat: 9.9816, lon: 76.2999, name: 'Ernakulam, Kochi' },
  { key: 'chennai', lat: 13.0827, lon: 80.2707, name: 'Chennai' },
  { key: 'madras', lat: 13.0827, lon: 80.2707, name: 'Chennai' },
  { key: 'hyderabad', lat: 17.385, lon: 78.4867, name: 'Hyderabad' },
  { key: 'kolkata', lat: 22.5726, lon: 88.3639, name: 'Kolkata' },
  { key: 'pune', lat: 18.5204, lon: 73.8567, name: 'Pune' },
  { key: 'gurugram', lat: 28.4595, lon: 77.0266, name: 'Gurugram' },
  { key: 'noida', lat: 28.5355, lon: 77.391, name: 'Noida' },
  { key: 'ahmedabad', lat: 23.0225, lon: 72.5714, name: 'Ahmedabad' },
  { key: 'jaipur', lat: 26.9124, lon: 75.7873, name: 'Jaipur' },
  { key: 'chandigarh', lat: 30.7333, lon: 76.7794, name: 'Chandigarh' },
  { key: 'lucknow', lat: 26.8467, lon: 80.9462, name: 'Lucknow' },
  { key: 'varanasi', lat: 25.3176, lon: 82.9739, name: 'Varanasi' },
  { key: 'goa', lat: 15.2993, lon: 74.124, name: 'Goa' },
  { key: 'coimbatore', lat: 11.0168, lon: 76.9558, name: 'Coimbatore' },
  { key: 'mysuru', lat: 12.2958, lon: 76.6394, name: 'Mysuru' },
  { key: 'thiruvananthapuram', lat: 8.5241, lon: 76.9366, name: 'Thiruvananthapuram' },
  { key: 'indore', lat: 22.7196, lon: 75.8577, name: 'Indore' },
  { key: 'bhopal', lat: 23.2599, lon: 77.4126, name: 'Bhopal' },
  { key: 'guwahati', lat: 26.1445, lon: 91.7362, name: 'Guwahati' },
  { key: 'surat', lat: 21.1702, lon: 72.8311, name: 'Surat' },
  { key: 'visakhapatnam', lat: 17.6868, lon: 83.2185, name: 'Visakhapatnam' },
];

const weatherCache = new Map<string, { data: WeatherCondition; expiresAt: number }>();
const geocodeCache = new Map<string, { lat: number; lon: number; resolvedName: string }>();

function cleanSearchQuery(query: string): string[] {
  const stripped = query
    .replace(/\(.*?\)/g, '')
    .replace(/•.*$/g, '')
    .replace(/\b\d{6}\b/g, '')
    .replace(/terminal\s+\d+/gi, '')
    .replace(/,\s*india$/gi, '')
    .trim();

  const candidates: string[] = [];
  if (stripped) candidates.push(stripped);

  if (stripped.includes(',')) {
    const parts = stripped.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts[0]) {
      candidates.push(parts[0]);
      const simplified = parts[0]
        .replace(/\b(metro station|station|junction|bus terminal|isbt|railway station|railway|airport|terminal)\b/gi, '')
        .trim();
      if (simplified && simplified.length >= 3 && simplified !== parts[0]) {
        candidates.push(simplified);
      }
    }
    if (parts.length > 1) {
      const cityPart = parts[parts.length - 1];
      if (cityPart && cityPart.length >= 3) {
        candidates.push(cityPart);
      }
      candidates.push(`${parts[0]} ${cityPart}`);
    }
  }

  for (const city of INDIAN_CITY_CONTEXTS) {
    const regex = new RegExp(`\\b${city.key}\\b`, 'i');
    if (regex.test(stripped) && !candidates.includes(city.name)) {
      candidates.push(city.name);
    }
  }

  return Array.from(new Set(candidates));
}

export async function geocodeLocation(
  locationQuery: string
): Promise<{ lat: number; lon: number; resolvedName: string } | null> {
  const clean = locationQuery.trim();
  if (!clean) return null;

  const cacheKey = clean.toLowerCase();
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey)!;
  }

  const normalized = clean.toLowerCase();

  // 1. Direct exact match in landmark database
  if (KNOWN_INDIAN_LOCATIONS[normalized]) {
    const loc = KNOWN_INDIAN_LOCATIONS[normalized];
    const result = { lat: loc.lat, lon: loc.lon, resolvedName: loc.name };
    geocodeCache.set(cacheKey, result);
    return result;
  }

  // 2. Word-boundary match in known landmarks (longest match first)
  const sortedLandmarks = Object.keys(KNOWN_INDIAN_LOCATIONS).sort((a, b) => b.length - a.length);
  for (const key of sortedLandmarks) {
    if (key.length >= 4) {
      const escaped = key.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      const wordRegex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (wordRegex.test(normalized)) {
        const loc = KNOWN_INDIAN_LOCATIONS[key];
        const result = { lat: loc.lat, lon: loc.lon, resolvedName: loc.name };
        geocodeCache.set(cacheKey, result);
        return result;
      }
    }
  }

  const cityContext = INDIAN_CITY_CONTEXTS.find((c) => {
    const regex = new RegExp(`\\b${c.key}\\b`, 'i');
    return regex.test(normalized);
  });

  // 3. Open-Meteo Geocoding API
  const queriesToTry = cleanSearchQuery(clean);
  for (const q of queriesToTry) {
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        q
      )}&count=10&language=en&format=json`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) continue;

      const data: any = await res.json();
      if (Array.isArray(data?.results) && data.results.length > 0) {
        const indianResults = data.results.filter(
          (r: any) => r.country_code === 'IN' || r.country?.toLowerCase() === 'india'
        );

        if (indianResults.length > 0) {
          let bestMatch = indianResults[0];
          if (cityContext) {
            const contextMatch = indianResults.find((r: any) => {
              const fullText = `${r.name} ${r.admin1 || ''} ${r.admin2 || ''} ${r.admin3 || ''}`.toLowerCase();
              return fullText.includes(cityContext.key);
            });
            if (contextMatch) bestMatch = contextMatch;
          }

          const resolvedName = [bestMatch.name, bestMatch.admin1, bestMatch.country]
            .filter(Boolean)
            .join(', ');

          const result = {
            lat: Number(bestMatch.latitude),
            lon: Number(bestMatch.longitude),
            resolvedName: resolvedName || bestMatch.name,
          };
          geocodeCache.set(cacheKey, result);
          return result;
        }

        const foreignMatch = data.results[0];
        const resolvedName = [foreignMatch.name, foreignMatch.admin1, foreignMatch.country]
          .filter(Boolean)
          .join(', ');

        const result = {
          lat: Number(foreignMatch.latitude),
          lon: Number(foreignMatch.longitude),
          resolvedName: resolvedName || foreignMatch.name,
        };
        geocodeCache.set(cacheKey, result);
        return result;
      }
    } catch {
      // Try next candidate
    }
  }

  // 4. OpenStreetMap Photon API fallback
  for (const q of queriesToTry.slice(0, 2)) {
    try {
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=20.5937&lon=78.9629&limit=5`;
      const res = await fetch(photonUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const photonData: any = await res.json();
        const features = Array.isArray(photonData?.features) ? photonData.features : [];
        const indianFeature =
          features.find(
            (f: any) =>
              f?.properties?.countrycode === 'IN' ||
              f?.properties?.country?.toLowerCase() === 'india'
          ) || features[0];
        if (indianFeature?.geometry?.coordinates?.length >= 2) {
          const [lon, lat] = indianFeature.geometry.coordinates;
          const p = indianFeature.properties || {};
          const resolvedName =
            [p.name, p.city || p.district, p.state].filter(Boolean).join(', ') || clean;
          const result = { lat: Number(lat), lon: Number(lon), resolvedName };
          geocodeCache.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Continue to city context fallback
    }
  }

  // 5. Fallback to matched city context
  if (cityContext) {
    const cityResult = {
      lat: cityContext.lat,
      lon: cityContext.lon,
      resolvedName: `${clean} (${cityContext.name})`,
    };
    geocodeCache.set(cacheKey, cityResult);
    return cityResult;
  }

  return null;
}

export async function fetchCurrentWeather(
  lat: number,
  lon: number,
  locationName: string
): Promise<WeatherCondition | null> {
  const roundedLat = Math.round(lat * 1000) / 1000;
  const roundedLon = Math.round(lon * 1000) / 1000;
  const cacheKey = `${roundedLat},${roundedLon}`;

  const cached = weatherCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return { ...cached.data, locationName };
  }

  try {
    const data = await fetchCurrentWeatherFromOpenMeteo(roundedLat, roundedLon, locationName);

    const condition: WeatherCondition = {
      locationName,
      temperature: data.temperature,
      conditionText: data.conditionText,
      weatherCode: data.weatherCode,
      isDay: data.isDay,
      apparentTemperature: data.apparentTemperature,
      precipitation: data.precipitation,
      humidity: data.humidity,
      windSpeed: data.windSpeed,
      cloudCover: data.cloudCover,
      latitude: roundedLat,
      longitude: roundedLon,
      source: 'Open-Meteo',
      timestamp: Date.now(),
    };

    weatherCache.set(cacheKey, {
      data: condition,
      expiresAt: Date.now() + 8 * 60 * 1000,
    });

    return condition;
  } catch (err) {
    console.error(`Failed to fetch weather for ${locationName}:`, err);
    return null;
  }
}

export async function getWeatherForLocation(locationString: string): Promise<WeatherCondition | null> {
  const geo = await geocodeLocation(locationString);
  if (!geo) return null;
  return fetchCurrentWeather(geo.lat, geo.lon, geo.resolvedName || locationString.trim());
}

export async function getRouteWeather(
  fromLocation: string,
  toLocation: string
): Promise<{ originWeather?: WeatherCondition; destinationWeather?: WeatherCondition }> {
  const [originResult, destResult] = await Promise.allSettled([
    getWeatherForLocation(fromLocation),
    getWeatherForLocation(toLocation),
  ]);

  return {
    originWeather: originResult.status === 'fulfilled' && originResult.value ? originResult.value : undefined,
    destinationWeather: destResult.status === 'fulfilled' && destResult.value ? destResult.value : undefined,
  };
}
