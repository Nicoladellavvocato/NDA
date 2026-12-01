// Full-bleed media for each section. Paths are relative to the site root (no leading slash):
// prefix them with import.meta.env.BASE_URL when rendering. Overlays/darkening are applied by the site, not baked in.
// Every creditId resolves in src/data/credits.ts.

export interface MediaItem {
  src: string; // 2400px WebP, 16:9
  srcSmall?: string; // 1200px WebP
  video?: string; // H.264 MP4, muted loop (no audio track)
  poster?: string; // first frame of the video
  alt: string;
  creditId: string;
  focal?: string; // CSS object-position
}

export const media: Record<string, MediaItem> = {
  // Hero: 18 s, 1280x720, 4.8 MB time-lapse of Earth at night from the ISS (green airglow, city lights).
  // `src`/`srcSmall` are a high-res still in the same mood (credit: heroStill) for reduced-motion / no-video.
  // `hero-1600.jpg` is a JPG fallback of the still.
  hero: {
    src: 'media/hero-2400.webp',
    srcSmall: 'media/hero-1200.webp',
    video: 'media/hero.mp4',
    poster: 'media/hero-poster.webp',
    alt: 'Time-lapse from the International Space Station: city lights drift past under a green band of airglow on the night side of Earth.',
    creditId: 'nasa-iss-airglow-video',
    focal: '50% 35%',
  },
  heroStill: {
    src: 'media/hero-2400.webp',
    srcSmall: 'media/hero-1200.webp',
    alt: 'City lights of North America seen from orbit at night beneath a thin glowing line of airglow and a starry sky.',
    creditId: 'nasa-iss070e062746',
    focal: '50% 35%',
  },
  cubesat: {
    src: 'media/cubesat-2400.webp',
    srcSmall: 'media/cubesat-1200.webp',
    alt: 'Two CubeSats drifting away from the International Space Station against black space, the blue limb of Earth below.',
    creditId: 'nasa-iss038e046586',
    focal: '50% 40%',
  },
  leonardo: {
    src: 'media/leonardo-2400.webp',
    srcSmall: 'media/leonardo-1200.webp',
    alt: 'A blue-lit anechoic chamber lined with radio-absorbing foam pyramids, an antenna test article on a positioner at its centre.',
    creditId: 'nasa-jsc2021e022488',
    focal: '60% 50%',
  },
  cassini: {
    src: 'media/cassini-2400.webp',
    srcSmall: 'media/cassini-1200.webp',
    alt: 'Sentinel-1 radar image of the Dnipro near Nova Kakhovka on 9 June 2023: floodwater in blue spreads across the floodplain below the breached dam.',
    creditId: 'markuse-kakhovka-2023',
    focal: '40% 45%',
  },
  f450: {
    src: 'media/f450-2400.webp',
    srcSmall: 'media/f450-1200.webp',
    alt: 'A dark quadcopter drone in flight, seen from below against a blue sky with high cloud.',
    creditId: 'commons-quadcopter-in-flight',
    focal: '58% 45%',
  },
  orbitlab: {
    src: 'media/orbitlab-2400.webp',
    srcSmall: 'media/orbitlab-1200.webp',
    alt: 'The International Space Station with its solar arrays, backdropped by black space and the curve of Earth.',
    creditId: 'nasa-iss01-389-023',
    focal: '45% 55%',
  },
  contact: {
    src: 'media/contact-2400.webp',
    srcSmall: 'media/contact-1200.webp',
    alt: "Orbital sunrise: the first rays of the Sun break over the thin blue line of Earth's atmosphere in darkness.",
    creditId: 'nasa-iss072e030246',
    focal: '70% 70%',
  },
  education: {
    src: 'media/education-2400.webp',
    srcSmall: 'media/education-1200.webp',
    alt: 'The Milky Way above a reddish band of airglow on the night-side horizon of Earth, photographed from the ISS.',
    creditId: 'nasa-iss073e0982696',
    focal: '50% 75%',
  },
  launch: {
    src: 'media/launch-2400.webp',
    srcSmall: 'media/launch-1200.webp',
    alt: 'A heavy-lift rocket lifts off at night between lightning towers, its exhaust lighting clouds of steam across the pad.',
    creditId: 'nasa-NHQ202211160203',
    focal: '50% 55%',
  },
  // Thesis chapter ("Light inside the laminate"). Right third is empty black: put the headline there.
  // Source is 2048 px wide, so the 2400 file is upscaled ~17% (soft fibre tips are inherent to the photo).
  // Thesis chapter (CFRP): glossy carbon-fibre rotor blades with raking light on black (Mars helicopter flight model
  // in a vacuum chamber). Calmest area is the dark upper-right; the hub sits centre-left.
  // Erasmus research (3D-printed metamaterials for aeroelastic applications): a morphing wing built from lattice
  // building blocks, in a dark wind-tunnel test section with a blue-lit flow conditioner behind. Small NASA mark on the wing nose.
  metamaterial: {
    src: 'media/metamaterial-2400.webp',
    srcSmall: 'media/metamaterial-1200.webp',
    alt: 'A swept wing assembled from repeating lattice cells, mounted in a dark wind-tunnel test section with blue light glowing at the far end.',
    creditId: 'nasa-LRC-2017-B701_P-01803',
    focal: '50% 60%',
  },
  // Alternative for the thesis chapter: sharp carbon-fibre twill on a loom (busy frame, no empty third).
  fbgAlt: {
    src: 'media/fbgAlt-2400.webp',
    srcSmall: 'media/fbgAlt-1200.webp',
    alt: 'Close-up of woven carbon-fibre twill fabric on a loom, its diagonal tows catching a band of warm light.',
    creditId: 'commons-carbon-fibre-weave',
    focal: '60% 50%',
  },
  deepspace: {
    src: 'media/deepspace-2400.webp',
    srcSmall: 'media/deepspace-1200.webp',
    alt: 'Infrared view of the Cosmic Cliffs in the Carina Nebula: glowing orange ridges of gas and dust beneath a blue, star-filled sky.',
    creditId: 'webb-cosmic-cliffs',
    focal: '50% 60%',
  },
};
