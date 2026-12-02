// Credits for every external media asset in public/media/ (see src/data/media.ts).
// NASA media: public domain (not copyrighted in the U.S.); used without implying NASA endorsement.

export interface Credit {
  title: string;
  author: string;
  licence: string;
  source: string;
}

export const credits: Record<string, Credit> = {
  'nasa-iss-airglow-video': {
    title: 'GOLD Resources: ISS Airglow (time-lapse of Earth at night from the International Space Station; trimmed, audio removed)',
    author: "NASA's Goddard Space Flight Center / ISS crew footage",
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/GSFC_20180124_m12825_ISS_Airglow',
  },
  'nasa-iss070e062746': {
    title: 'City lights of North America under airglow and a starry sky (iss070e062746)',
    author: 'NASA / ISS Expedition 70 crew',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/iss070e062746',
  },
  'nasa-iss038e046586': {
    title: 'NanoRacks CubeSat Deployment (ISS038-E-046586)',
    author: 'NASA / ISS Expedition 38 crew',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/iss038e046586',
  },
  'nasa-jsc2021e022488': {
    title: "xEMU Antenna Testing in JSC's Anechoic Chamber (jsc2021e022488)",
    author: 'NASA / Norah Moran',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/jsc2021e022488',
  },
  'markuse-kakhovka-2023': {
    title:
      'Kakhovka Dam, Ukraine, before and after its June 6th 2023 destruction (cropped: Sentinel-1 panel, 9 June 2023)',
    author: 'Pierre Markuse. Contains modified Copernicus Sentinel data [2023], processed by Pierre Markuse',
    licence: 'CC BY 2.0 (https://creativecommons.org/licenses/by/2.0/)',
    source:
      'https://commons.wikimedia.org/wiki/File:Kakhovka_Dam,_Ukraine,_before_and_after_its_June_6th_2023_destruction_(52964161138).jpg',
  },
  'commons-quadcopter-in-flight': {
    title: 'Quadcopter Drone in flight',
    author: 'Project Kei (Wikimedia Commons)',
    licence: 'CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/)',
    source: 'https://commons.wikimedia.org/wiki/File:Quadcopter_Drone_in_flight.jpg',
  },
  'nasa-iss01-389-023': {
    title: 'Expedition One crew flyaround of ISS (ISS001-389-023)',
    author: 'NASA / ISS Expedition 1 crew',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/iss01-389-023',
  },
  'nasa-iss072e030246': {
    title: "The first rays of an orbital sunrise illuminate Earth's atmosphere (iss072e030246)",
    author: 'NASA / ISS Expedition 72 crew',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/iss072e030246',
  },
  'nasa-iss073e0982696': {
    title: 'A reddish airglow blankets Earth beneath the Milky Way (iss073e0982696)',
    author: 'NASA / ISS Expedition 73 crew',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/iss073e0982696',
  },
  'nasa-NHQ202211160203': {
    title: 'Artemis I Launch (NHQ202211160203)',
    author: 'NASA / Bill Ingalls',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/NHQ202211160203',
  },
  'commons-carbon-fibre-weave': {
    title: 'Carbon fibre weave (cropped)',
    author: 'Christine Twigg (Wikimedia Commons)',
    licence: 'CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/)',
    source: 'https://commons.wikimedia.org/wiki/File:Carbon_fibre_weave.jpg',
  },
  'nasa-LRC-2017-B701_P-01803': {
    title: 'MADCAT (Mission Adaptive Digital Composite Aerostructure Technologies) model in the 14x22 Foot Subsonic Tunnel, NASA Langley (cropped)',
    author: 'NASA / Harlen Capen',
    licence: 'Public domain (NASA)',
    source: 'https://images.nasa.gov/details/LRC-2017-B701_P-01803',
  },
  'webb-cosmic-cliffs': {
    title: "NASA's Webb Reveals Cosmic Cliffs, Glittering Landscape of Star Birth (NIRCam, Carina Nebula)",
    author: 'NASA, ESA, CSA, STScI',
    licence: 'Public domain (NASA)',
    source:
      'https://commons.wikimedia.org/wiki/File:NASA%E2%80%99s_Webb_Reveals_Cosmic_Cliffs,_Glittering_Landscape_of_Star_Birth.jpg',
  },
  'nasa-blue-marble-texture': {
    title: 'Blue Marble: land and oceans (3D globe day texture)',
    author: 'NASA Visible Earth / NASA Goddard Space Flight Center',
    licence: 'Public domain (NASA)',
    source: 'https://commons.wikimedia.org/wiki/File:Whole_world_-_land_and_oceans_12000.jpg',
  },
  'nasa-black-marble-texture': {
    title: 'Black Marble 2012: the Earth at night (3D globe night texture)',
    author: 'NASA Earth Observatory / Suomi NPP VIIRS',
    licence: 'Public domain (NASA)',
    source: 'https://commons.wikimedia.org/wiki/File:The_earth_at_night.jpg',
  },
  'eox-s2cloudless-2024': {
    title: 'Sentinel-2 cloudless 2024 (basemap of the Orbit Lab Sentinel explorer)',
    author: 'EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024)',
    licence: 'CC BY-NC-SA 4.0',
    source: 'https://s2maps.eu',
  },
};
