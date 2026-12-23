// where the player map can put a pin. people type their city into start.gg, so these are the spellings found so far, and
// a place not listed here counts toward its region or state. coordinates are each place's center, nothing finer
export const CITIES = {
  // western new york
  'buffalo|NY': ['Buffalo, NY', 42.886, -78.878], 'amherst|NY': ['Amherst, NY', 42.978, -78.8],
  'east amherst|NY': ['East Amherst, NY', 43.018, -78.7], 'williamsville|NY': ['Williamsville, NY', 42.963, -78.737],
  'getzville|NY': ['Getzville, NY', 43.022, -78.752], 'cheektowaga|NY': ['Cheektowaga, NY', 42.903, -78.755],
  'lancaster|NY': ['Lancaster, NY', 42.9, -78.67], 'depew|NY': ['Depew, NY', 42.904, -78.692],
  'tonawanda|NY': ['Tonawanda, NY', 43.02, -78.88], 'north tonawanda|NY': ['North Tonawanda, NY', 43.039, -78.864],
  'kenmore|NY': ['Kenmore, NY', 42.966, -78.87], 'west seneca|NY': ['West Seneca, NY', 42.85, -78.8],
  'orchard park|NY': ['Orchard Park, NY', 42.768, -78.744], 'hamburg|NY': ['Hamburg, NY', 42.716, -78.829],
  'lackawanna|NY': ['Lackawanna, NY', 42.825, -78.823], 'grand island|NY': ['Grand Island, NY', 43.033, -78.963],
  'niagara falls|NY': ['Niagara Falls, NY', 43.096, -79.037], 'lockport|NY': ['Lockport, NY', 43.171, -78.691],
  'clarence|NY': ['Clarence, NY', 42.977, -78.592], 'silver creek|NY': ['Silver Creek, NY', 42.544, -79.167],
  'fredonia|NY': ['Fredonia, NY', 42.44, -79.332], 'dunkirk|NY': ['Dunkirk, NY', 42.479, -79.333],
  'jamestown|NY': ['Jamestown, NY', 42.097, -79.235], 'batavia|NY': ['Batavia, NY', 42.998, -78.188],
  'east aurora|NY': ['East Aurora, NY', 42.768, -78.614],
  // the rest of new york
  'rochester|NY': ['Rochester, NY', 43.157, -77.615], 'syracuse|NY': ['Syracuse, NY', 43.048, -76.147],
  'albany|NY': ['Albany, NY', 42.653, -73.756], 'ithaca|NY': ['Ithaca, NY', 42.444, -76.502],
  'binghamton|NY': ['Binghamton, NY', 42.099, -75.918], 'utica|NY': ['Utica, NY', 43.101, -75.233],
  'new york|NY': ['New York, NY', 40.713, -74.006], 'brooklyn|NY': ['Brooklyn, NY', 40.65, -73.95],
  'bronx|NY': ['Bronx, NY', 40.845, -73.865], 'queens|NY': ['Queens, NY', 40.728, -73.794],
  'staten island|NY': ['Staten Island, NY', 40.579, -74.151], 'yonkers|NY': ['Yonkers, NY', 40.931, -73.899],
  'white plains|NY': ['White Plains, NY', 41.034, -73.763], 'middletown|NY': ['Middletown, NY', 41.445, -74.422],
  'merrick|NY': ['Merrick, NY', 40.663, -73.551],
  // around the country
  'chicago|IL': ['Chicago, IL', 41.878, -87.63], 'rockford|IL': ['Rockford, IL', 42.271, -89.094],
  'houston|TX': ['Houston, TX', 29.76, -95.37], 'dallas|TX': ['Dallas, TX', 32.777, -96.797], 'austin|TX': ['Austin, TX', 30.267, -97.743],
  'detroit|MI': ['Detroit, MI', 42.331, -83.046], 'san diego|CA': ['San Diego, CA', 32.716, -117.161],
  'los angeles|CA': ['Los Angeles, CA', 34.052, -118.244], 'san francisco|CA': ['San Francisco, CA', 37.775, -122.419],
  'san jose|CA': ['San Jose, CA', 37.339, -121.894], 'vista|CA': ['Vista, CA', 33.2, -117.243],
  'cincinnati|OH': ['Cincinnati, OH', 39.103, -84.512], 'cleveland|OH': ['Cleveland, OH', 41.499, -81.694],
  'columbus|OH': ['Columbus, OH', 39.961, -82.999], 'baltimore|MD': ['Baltimore, MD', 39.29, -76.612],
  'providence|RI': ['Providence, RI', 41.824, -71.413], 'boston|MA': ['Boston, MA', 42.36, -71.059],
  'shrewsbury|MA': ['Shrewsbury, MA', 42.296, -71.713], 'pittsburgh|PA': ['Pittsburgh, PA', 40.441, -79.996],
  'philadelphia|PA': ['Philadelphia, PA', 39.953, -75.165], 'erie|PA': ['Erie, PA', 42.129, -80.085],
  'collegeville|PA': ['Collegeville, PA', 40.186, -75.452], 'las vegas|NV': ['Las Vegas, NV', 36.17, -115.14],
  'miami|FL': ['Miami, FL', 25.762, -80.192], 'orlando|FL': ['Orlando, FL', 28.538, -81.379], 'tampa|FL': ['Tampa, FL', 27.951, -82.457],
  'sheboygan|WI': ['Sheboygan, WI', 43.751, -87.714], 'fairfax|VA': ['Fairfax, VA', 38.846, -77.306],
  'portland|ME': ['Portland, ME', 43.661, -70.255], 'fayetteville|NC': ['Fayetteville, NC', 35.053, -78.878],
  'charlotte|NC': ['Charlotte, NC', 35.227, -80.843], 'raleigh|NC': ['Raleigh, NC', 35.78, -78.639],
  'lincoln|NE': ['Lincoln, NE', 40.814, -96.703], 'atlanta|GA': ['Atlanta, GA', 33.749, -84.388],
  'seattle|WA': ['Seattle, WA', 47.606, -122.332], 'denver|CO': ['Denver, CO', 39.739, -104.99],
  'phoenix|AZ': ['Phoenix, AZ', 33.448, -112.074], 'washington|DC': ['Washington, DC', 38.907, -77.037],
  // canada
  'toronto|ON': ['Toronto, ON', 43.653, -79.383], 'hamilton|ON': ['Hamilton, ON', 43.256, -79.869],
  'beamsville|ON': ['Beamsville, ON', 43.166, -79.476], 'oakville|ON': ['Oakville, ON', 43.467, -79.687],
  'milton|ON': ['Milton, ON', 43.518, -79.877], 'niagara falls|ON': ['Niagara Falls, ON', 43.09, -79.085],
  'st. catharines|ON': ['St. Catharines, ON', 43.159, -79.247], 'mississauga|ON': ['Mississauga, ON', 43.589, -79.644],
  'burlington|ON': ['Burlington, ON', 43.326, -79.799], 'ottawa|ON': ['Ottawa, ON', 45.421, -75.697],
  'london|ON': ['London, ON', 42.984, -81.245], 'montreal|QC': ['Montreal, QC', 45.502, -73.567],
};

// what people type for a place, in new york, where most of them are
export const NY_SPELLINGS = {
  nyc: 'new york', 'new york city': 'new york', manhattan: 'new york', 'new york brooklyn': 'brooklyn', 'the bronx': 'bronx',
  buffall: 'buffalo', 'buffalo/li': 'buffalo', 'buffalo/long island': 'buffalo', 'buffalo/nyc area': 'buffalo',
  'rochester ny': 'rochester', tonowanda: 'tonawanda',
  'corona, queens': 'queens', 'queens village': 'queens', 'rego park': 'queens', jamaica: 'queens',
  'forest hills': 'queens', 'far rockaway': 'queens', rosedale: 'queens',
  // a state typed as a city
  ny: null, n: null,
};

// new york towns too small for a pin of their own still say more than the middle of the state does
export const REGIONS = {
  wny: {
    name: 'Western NY',
    at: [42.73, -78.45],
    towns: new Set([
      'buffalo', 'getzville', 'depew', 'akron', 'alden', 'angola', 'arkport', 'attica', 'blasdell', 'clarence', 'clarence center',
      'cowlesville', 'derby', 'dunkirk', 'east amherst', 'east aurora', 'eden', 'eggertsville', 'elma', 'evans', 'falconer', 'fredonia',
      'gasport', 'grand island', 'hamburg', 'holland', 'jamestown', 'kenmore', 'lackawanna', 'lewiston', 'lockport', 'marilla', 'mayville',
      'medina', 'middleport', 'newfane', 'niagara falls', 'north tonawanda', 'olean', 'orchard park', 'pendleton', 'ransomville',
      'salamanca', 'sanborn', 'silver creek', 'sloan', 'snyder', 'springville', 'tonawanda', 'west falls', 'west seneca', 'westfield',
      'williamsville', 'wilson', 'youngstown', 'batavia', 'albion', 'amherst', 'cheektowaga', 'lancaster',
    ]),
  },
  li: {
    name: 'Long Island',
    at: [40.79, -73.13],
    towns: new Set([
      'long island', 'babylon', 'bellmore', 'dix hills', 'e northport', 'east islip', 'freeport', 'hauppauge', 'huntington', 'kings point',
      'lindenhurst', 'massapequa', 'massapequa park', 'mastic beach', 'merrick', 'patchogue', 'smithtown', 'west sayville',
    ]),
  },
};

export const STATES = {
  AL: ['Alabama', 32.8, -86.8], AK: ['Alaska', 64.2, -152.5], AZ: ['Arizona', 34.2, -111.6], AR: ['Arkansas', 34.8, -92.2],
  CA: ['California', 37.2, -119.5], CO: ['Colorado', 39, -105.5], CT: ['Connecticut', 41.6, -72.7], DE: ['Delaware', 39, -75.5],
  DC: ['Washington, DC', 38.9, -77], FL: ['Florida', 28.6, -82.4], GA: ['Georgia', 32.7, -83.4], HI: ['Hawaii', 20.8, -156.3],
  ID: ['Idaho', 44.4, -114.6], IL: ['Illinois', 40, -89.2], IN: ['Indiana', 39.9, -86.3], IA: ['Iowa', 42, -93.5],
  KS: ['Kansas', 38.5, -98.4], KY: ['Kentucky', 37.5, -85.3], LA: ['Louisiana', 31, -92], ME: ['Maine', 45.3, -69.2],
  MD: ['Maryland', 39, -76.8], MA: ['Massachusetts', 42.3, -71.8], MI: ['Michigan', 44.3, -85.4], MN: ['Minnesota', 46.3, -94.3],
  MS: ['Mississippi', 32.7, -89.7], MO: ['Missouri', 38.4, -92.5], MT: ['Montana', 47, -109.6], NE: ['Nebraska', 41.5, -99.8],
  NV: ['Nevada', 39.3, -116.6], NH: ['New Hampshire', 43.7, -71.6], NJ: ['New Jersey', 40.2, -74.7], NM: ['New Mexico', 34.4, -106.1],
  NY: ['New York', 42.9, -75.5], NC: ['North Carolina', 35.5, -79.4], ND: ['North Dakota', 47.5, -100.5], OH: ['Ohio', 40.3, -82.8],
  OK: ['Oklahoma', 35.6, -97.5], OR: ['Oregon', 43.9, -120.6], PA: ['Pennsylvania', 40.9, -77.8], RI: ['Rhode Island', 41.7, -71.6],
  SC: ['South Carolina', 33.9, -80.9], SD: ['South Dakota', 44.4, -100.2], TN: ['Tennessee', 35.9, -86.4], TX: ['Texas', 31.5, -99.3],
  UT: ['Utah', 39.3, -111.7], VT: ['Vermont', 44.1, -72.7], VA: ['Virginia', 37.5, -78.8], WA: ['Washington', 47.4, -120.4],
  WV: ['West Virginia', 38.6, -80.6], WI: ['Wisconsin', 44.6, -89.9], WY: ['Wyoming', 43, -107.6],
};

export const PROVINCES = {
  ON: ['Ontario', 44.6, -79.6], QC: ['Quebec', 46.8, -71.2], BC: ['British Columbia', 49.5, -123], AB: ['Alberta', 51, -114],
  MB: ['Manitoba', 49.9, -97.1], NS: ['Nova Scotia', 44.7, -63.6], NB: ['New Brunswick', 46.5, -66.2], SK: ['Saskatchewan', 52.1, -106.7],
};

export const COUNTRIES = {
  Canada: [56.1, -96], Mexico: [23.6, -102.5], 'United Kingdom': [55.4, -3.4], Japan: [36.2, 138.3], Austria: [47.5, 14.5],
  France: [46.6, 2.4], Germany: [51.2, 10.4], Netherlands: [52.1, 5.3], Greece: [39.1, 21.8], Finland: [61.9, 25.7],
  Azerbaijan: [40.1, 47.6], Peru: [-9.2, -75], Ecuador: [-1.4, -78.2], Chile: [-35.7, -71.5], Guatemala: [15.8, -90.2],
  Australia: [-25.3, 133.8], Brazil: [-14.2, -51.9], Spain: [40.5, -3.7], Italy: [41.9, 12.6], Sweden: [60.1, 18.6], Norway: [60.5, 8.5],
  Denmark: [56.3, 9.5], Ireland: [53.4, -8.2], Belgium: [50.5, 4.5], Switzerland: [46.8, 8.2], Portugal: [39.4, -8.2], Poland: [51.9, 19.1],
  India: [20.6, 79], China: [35.9, 104.2], 'South Korea': [35.9, 127.8], Philippines: [12.9, 121.8], Colombia: [4.6, -74.3],
  Argentina: [-38.4, -63.6], 'Puerto Rico': [18.2, -66.6], 'Dominican Republic': [18.7, -70.2], 'New Zealand': [-40.9, 174.9],
};
