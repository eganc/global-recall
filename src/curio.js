// Daily curios. Mirrored inline in play.html ("Mirror of src/curio.js"),
// verbatim minus the exports; curio.test.js checks the copy.
//
// After the Daily, one optional bonus pin: a real place that isn't a country
// (Timbuktu, Pitch Lake, the Diomede Islands), always inside one of that
// day's ten, with two lines of story on the reveal. It scores up to 100 by
// distance alone and stays off the 1,000, the boards and the streak.
//
// Each card is written from its Wikipedia article (`wiki`, English title),
// in our own words: Wikipedia's text is CC BY-SA, so we paraphrase and link
// rather than quote. `wikiFr` is the French title where it differs; the
// French link goes through Wikipedia's search so a near miss still lands.
// Coordinates are to a few km, which is below the 20 km a point.
// Keyed by Daily number. `country` is the canonical name, and the test
// checks it is one of that Daily's ten.

export const CURIO_KM_PER_PT = 20;

export const CURIOS = {
  222: { country: 'Trinidad and Tobago', lat: 10.2316, lng: -61.6286, wiki: 'Pitch_Lake',
    name: { en: 'Pitch Lake', fr: 'Pitch Lake' },
    text: { en: 'A lake of natural asphalt, an estimated 10 million tons of it, about 76 m deep. Microbes live inside the tar.',
            fr: 'Un lac d’asphalte naturel, environ 10 millions de tonnes, profond d’à peu près 76 m. Des microbes vivent dans le goudron.' } },
  223: { country: 'Turkmenistan', lat: 40.2526, lng: 58.4397, wiki: 'Darvaza_gas_crater', wikiFr: 'Cratère de Darvaza',
    name: { en: 'Darvaza gas crater', fr: 'Cratère de Darvaza' },
    text: { en: 'A crater 60 to 70 m wide that has burned since about 1971, after drilling broke into a gas cavern. Its flames have lost three quarters of their heat in three years.',
            fr: 'Un cratère de 60 à 70 m qui brûle depuis 1971 environ, quand un forage a crevé une poche de gaz. Ses flammes ont perdu les trois quarts de leur chaleur en trois ans.' } },
  224: { country: 'Laos', lat: 19.4307, lng: 103.1525, wiki: 'Plain_of_Jars', wikiFr: 'Plaine des Jarres',
    name: { en: 'Plain of Jars', fr: 'Plaine des Jarres' },
    text: { en: 'Over 2,100 stone jars, some weighing 14 tons, probably for burials, some placed as early as 1240 BC. Fewer than 10% have been studied: the plain is full of unexploded bombs.',
            fr: 'Plus de 2 100 jarres de pierre, certaines de 14 tonnes, sans doute funéraires, posées dès 1240 av. J.-C. pour les plus vieilles. Moins de 10 % ont été étudiées : la plaine est truffée de bombes non explosées.' } },
  225: { country: 'Madagascar', lat: -20.2507, lng: 44.4186, wiki: 'Avenue_of_the_Baobabs', wikiFr: 'Allée des baobabs',
    name: { en: 'Avenue of the Baobabs', fr: 'Allée des baobabs' },
    text: { en: 'About 25 baobabs, 30 m tall, line a dirt road near Morondava. The forest around them was cleared for farms, and the baobabs were spared.',
            fr: 'Environ 25 baobabs de 30 m bordent une piste près de Morondava. La forêt autour a été défrichée pour les cultures, mais on a gardé les baobabs.' } },
  226: { country: 'Australia', lat: -10.4900, lng: 105.6200, wiki: 'Christmas_Island', wikiFr: 'Île Christmas',
    name: { en: 'Christmas Island', fr: 'Île Christmas' },
    text: { en: 'Named by a captain who sailed past on Christmas Day 1643. It’s Australian, but 1,550 km from the mainland and 350 km from Java. Its red crabs march to the sea at this time of year.',
            fr: 'Baptisée par un capitaine qui l’a croisée le jour de Noël 1643. Elle est australienne, mais à 1 550 km du continent et à 350 km de Java. Ses crabes rouges migrent vers la mer en cette saison.' } },
  227: { country: 'Nepal', lat: 27.4833, lng: 83.2767, wiki: 'Lumbini',
    name: { en: 'Lumbini', fr: 'Lumbini' },
    text: { en: 'Traditionally the birthplace of the Buddha, around 563 BCE. A pillar from Emperor Ashoka’s visit in the 3rd century BCE was rediscovered in 1896.',
            fr: 'Lieu de naissance du Bouddha selon la tradition, vers 563 av. J.-C. Une colonne laissée par l’empereur Ashoka au IIIe siècle av. J.-C. a été retrouvée en 1896.' } },
  228: { country: 'Mali', lat: 13.9053, lng: -4.5556, wiki: 'Great_Mosque_of_Djenné', wikiFr: 'Grande mosquée de Djenné',
    name: { en: 'Great Mosque of Djenné', fr: 'Grande mosquée de Djenné' },
    text: { en: 'The largest mud-brick building in the world, rebuilt in 1907. Each year the whole town replasters it, starting with a race to deliver the first load.',
            fr: 'Le plus grand bâtiment en briques de terre crue au monde, reconstruit en 1907. Chaque année, toute la ville le recrépit, en commençant par une course pour livrer le premier chargement.' } },
  229: { country: 'Russia', lat: 65.7700, lng: -169.0000, wiki: 'Diomede_Islands', wikiFr: 'Îles Diomède',
    name: { en: 'Diomede Islands', fr: 'Îles Diomède' },
    text: { en: 'Two islands 3.8 km apart: Big Diomede is Russian, Little Diomede is American. The date line runs between them, so they’re called Tomorrow Island and Yesterday Island.',
            fr: 'Deux îles à 3,8 km l’une de l’autre : la Grande Diomède est russe, la Petite Diomède américaine. La ligne de changement de date passe entre les deux, d’où leurs surnoms, l’île de Demain et l’île d’Hier.' } },
  230: { country: 'Palau', lat: 7.1610, lng: 134.3760, wiki: 'Jellyfish_Lake', wikiFr: 'Lac aux méduses',
    name: { en: 'Jellyfish Lake', fr: 'Lac aux méduses' },
    text: { en: 'A 12,000-year-old marine lake where millions of golden jellyfish cross the water every day. Their stings are too weak to hurt, so people snorkel among them.',
            fr: 'Un lac marin de 12 000 ans que des millions de méduses dorées traversent chaque jour. Leurs piqûres sont trop faibles pour faire mal : on y nage parmi elles avec masque et tuba.' } },
  231: { country: 'New Zealand', lat: -40.3460, lng: 176.5390, wiki: 'Taumatawhakatangihangakoauauotamateaturipukakapikimaungahoronukupokaiwhenuakitanatahu',
    name: { en: 'Taumata… hill', fr: 'Colline Taumata…' },
    text: { en: 'A 305 m hill near Pōrangahau with an 85-letter Māori name, often called the longest place name in the world. It tells of Tamatea playing his flute for his beloved.',
            fr: 'Une colline de 305 m près de Pōrangahau, au nom maori de 85 lettres, souvent cité comme le plus long toponyme du monde. Il raconte Tamatea jouant de la flûte pour sa bien-aimée.' } },
  232: { country: 'Zambia', lat: -17.9243, lng: 25.8572, wiki: 'Victoria_Falls', wikiFr: 'Chutes Victoria',
    name: { en: 'Victoria Falls', fr: 'Chutes Victoria' },
    text: { en: 'The world’s largest sheet of falling water, 1,708 m wide and 108 m high. Its local name, Mosi-oa-Tunya, means the Smoke That Thunders.',
            fr: 'Le plus grand rideau d’eau du monde : 1 708 m de large, 108 m de haut. Son nom local, Mosi-oa-Tunya, veut dire « la fumée qui gronde ».' } },
  233: { country: 'Turkey', lat: 37.2233, lng: 38.9224, wiki: 'Göbekli_Tepe',
    name: { en: 'Göbekli Tepe', fr: 'Göbekli Tepe' },
    text: { en: 'Carved stone pillars raised around 9500 BCE, before pottery was invented: the oldest known megaliths in the world. Only about 10% of the site has been dug.',
            fr: 'Des piliers de pierre sculptés dressés vers 9500 av. J.-C., avant l’invention de la poterie : les plus vieux mégalithes connus. Environ 10 % du site seulement a été fouillé.' } },
  234: { country: 'Ethiopia', lat: 12.0317, lng: 39.0411, wiki: 'Lalibela',
    name: { en: 'Lalibela', fr: 'Lalibela' },
    text: { en: 'Eleven churches carved down into solid rock, mostly in the 12th and 13th centuries. Tradition says the king meant them as a second Jerusalem.',
            fr: 'Onze églises taillées dans la roche, vers le bas, surtout aux XIIe et XIIIe siècles. Selon la tradition, le roi voulait en faire une seconde Jérusalem.' } },
  235: { country: 'Venezuela', lat: 5.9675, lng: -62.5356, wiki: 'Angel_Falls', wikiFr: 'Salto Ángel',
    name: { en: 'Angel Falls', fr: 'Salto Ángel' },
    text: { en: 'The world’s tallest uninterrupted waterfall, 979 m. It’s named after Jimmie Angel, the American pilot who first flew over it, in 1933.',
            fr: 'La plus haute chute d’eau ininterrompue du monde : 979 m. Elle porte le nom de Jimmie Angel, le pilote américain qui l’a survolée le premier, en 1933.' } },
  236: { country: 'Canada', lat: 82.5018, lng: -62.3481, wiki: 'Alert,_Nunavut',
    name: { en: 'Alert', fr: 'Alert' },
    text: { en: 'The northernmost continuously inhabited place on Earth, 817 km from the North Pole. Nobody lives there for good: its 55 or so people are on military and weather tours.',
            fr: 'Le lieu habité en permanence le plus au nord de la planète, à 817 km du pôle Nord. Personne n’y vit pour de bon : la cinquantaine de personnes sur place y font des séjours militaires ou météo.' } },
  237: { country: 'Myanmar', lat: 21.1717, lng: 94.8585, wiki: 'Bagan',
    name: { en: 'Bagan', fr: 'Bagan' },
    text: { en: 'More than 10,000 temples, stupas and monasteries were built here over 250 years. Over 2,200 still stand across the plain.',
            fr: 'Plus de 10 000 temples, stupas et monastères y ont été bâtis en 250 ans. Plus de 2 200 sont encore debout dans la plaine.' } },
  238: { country: 'Chile', lat: -27.1127, lng: -109.3497, wiki: 'Easter_Island', wikiFr: 'Île de Pâques',
    name: { en: 'Easter Island', fr: 'Île de Pâques' },
    text: { en: 'Nearly 1,000 moai stand on one of the most remote inhabited islands on Earth, 3,512 km off the Chilean coast.',
            fr: 'Près de 1 000 moaï se dressent sur l’une des îles habitées les plus isolées du monde, à 3 512 km des côtes chiliennes.' } },
  239: { country: 'Belgium', lat: 51.4380, lng: 4.9295, wiki: 'Baarle-Hertog', wikiFr: 'Baerle-Duc',
    name: { en: 'Baarle-Hertog', fr: 'Baerle-Duc' },
    text: { en: '22 scraps of Belgium sit inside the Netherlands, and some hold Dutch scraps of their own. The border cuts through one front door, so that house has two addresses.',
            fr: '22 morceaux de Belgique sont enclavés aux Pays-Bas, et certains contiennent à leur tour des bouts de Pays-Bas. La frontière coupe une porte d’entrée en deux : la maison a deux adresses.' } },
  240: { country: 'Indonesia', lat: -6.1020, lng: 105.4230, wiki: 'Krakatoa',
    name: { en: 'Krakatoa', fr: 'Krakatoa' },
    text: { en: 'Its 1883 eruption was heard in Perth, 3,110 km away. In 1927 a new volcano, Anak Krakatau, rose out of the sea where it had stood.',
            fr: 'Son éruption de 1883 a été entendue jusqu’à Perth, à 3 110 km. En 1927, un nouveau volcan, l’Anak Krakatau, est sorti de la mer à sa place.' } },
  241: { country: 'Namibia', lat: -24.7593, lng: 15.2924, wiki: 'Deadvlei',
    name: { en: 'Deadvlei', fr: 'Deadvlei' },
    text: { en: 'Black trees on a white clay pan, ringed by some of the highest dunes on Earth. They died 600 to 700 years ago, and it’s too dry for them to rot.',
            fr: 'Des arbres noirs sur un sol d’argile blanche, entourés de certaines des plus hautes dunes du monde. Morts il y a 600 à 700 ans, ils ne pourrissent pas : l’air est trop sec.' } },
  242: { country: 'Norway', lat: 78.2357, lng: 15.4913, wiki: 'Svalbard_Global_Seed_Vault', wikiFr: 'Réserve mondiale de semences du Svalbard',
    name: { en: 'Svalbard Global Seed Vault', fr: 'Réserve mondiale de semences du Svalbard' },
    text: { en: 'A backup of the world’s crops, dug into an Arctic mountain: over 1.3 million seed samples. The first withdrawal came in 2015, to replace a genebank cut off by Syria’s war.',
            fr: 'Une copie de secours des cultures du monde, creusée dans une montagne arctique : plus de 1,3 million d’échantillons de semences. Le premier retrait date de 2015, pour remplacer une banque de gènes coupée par la guerre en Syrie.' } },
  243: { country: 'Saudi Arabia', lat: 20.0000, lng: 50.0000, wiki: 'Rub\'_al_Khali', wikiFr: 'Rub al-Khali',
    name: { en: 'Rub’ al Khali', fr: 'Rub al-Khali' },
    text: { en: 'The Empty Quarter, the largest continuous sand desert on Earth: about 650,000 km² across four countries, with dunes up to 250 m high.',
            fr: 'Le « Quart vide », le plus grand désert de sable d’un seul tenant : environ 650 000 km² sur quatre pays, avec des dunes jusqu’à 250 m.' } },
  244: { country: 'Kazakhstan', lat: 45.9650, lng: 63.3050, wiki: 'Baikonur_Cosmodrome', wikiFr: 'Cosmodrome de Baïkonour',
    name: { en: 'Baikonur Cosmodrome', fr: 'Cosmodrome de Baïkonour' },
    text: { en: 'Sputnik and Yuri Gagarin both launched from here. It’s in Kazakhstan, but Russia rents it for US$115 million a year, until 2050.',
            fr: 'Spoutnik et Youri Gagarine sont partis d’ici. Le site est au Kazakhstan, mais la Russie le loue 115 millions de dollars US par an, jusqu’en 2050.' } },
  245: { country: 'Afghanistan', lat: 34.8320, lng: 67.8260, wiki: 'Buddhas_of_Bamiyan', wikiFr: 'Bouddhas de Bâmiyân',
    name: { en: 'Buddhas of Bamiyan', fr: 'Bouddhas de Bâmiyân' },
    text: { en: 'Two Buddhas, 38 m and 55 m tall, carved into a cliff around 600 CE. The Taliban destroyed them in March 2001.',
            fr: 'Deux bouddhas de 38 et 55 m, taillés dans une falaise vers l’an 600. Les talibans les ont détruits en mars 2001.' } },
  246: { country: 'Israel', lat: 31.5000, lng: 35.5000, wiki: 'Dead_Sea', wikiFr: 'Mer Morte',
    name: { en: 'Dead Sea', fr: 'Mer Morte' },
    text: { en: 'Its shores are the lowest land on Earth, 440 m below sea level. The water is almost 10 times saltier than the ocean, and it falls more than a metre a year.',
            fr: 'Ses rives sont les terres les plus basses du monde, à 440 m sous le niveau de la mer. L’eau est presque 10 fois plus salée que l’océan, et son niveau baisse de plus d’un mètre par an.' } },
  247: { country: 'Uzbekistan', lat: 43.7683, lng: 59.0214, wiki: 'Moynaq',
    name: { en: 'Moynaq', fr: 'Moynaq' },
    text: { en: 'Once Uzbekistan’s only port, on the Aral Sea. The sea has shrunk so far that the shore is now about 150 km away, and the fishing fleet rusts in the sand.',
            fr: 'Autrefois le seul port de l’Ouzbékistan, sur la mer d’Aral. La mer a tant reculé que le rivage est à environ 150 km, et la flotte de pêche rouille dans le sable.' } },
  248: { country: 'Guatemala', lat: 17.2220, lng: -89.6237, wiki: 'Tikal',
    name: { en: 'Tikal', fr: 'Tikal' },
    text: { en: 'A Maya city of up to 90,000 people. Its 70 m Temple IV stood in for the rebel base on Yavin 4 in the first Star Wars, in 1977.',
            fr: 'Une cité maya qui a compté jusqu’à 90 000 habitants. Son Temple IV, haut de 70 m, a joué la base rebelle de Yavin 4 dans le premier Star Wars, en 1977.' } },
  249: { country: 'Greece', lat: 39.7217, lng: 21.6306, wiki: 'Meteora', wikiFr: 'Météores',
    name: { en: 'Meteora', fr: 'Météores' },
    text: { en: 'Monasteries on top of rock pillars above Kalabaka. Monks once got up by long ladders or by being hauled up in nets; steps came only in the 1920s.',
            fr: 'Des monastères au sommet de pitons rocheux au-dessus de Kalambaka. Les moines y montaient par de longues échelles ou hissés dans des filets ; les marches ne datent que des années 1920.' } },
  250: { country: 'Gabon', lat: -1.4000, lng: 13.1600, wiki: 'Natural_nuclear_fission_reactor', wikiFr: 'Réacteur nucléaire naturel d’Oklo',
    name: { en: 'Oklo', fr: 'Oklo' },
    text: { en: 'About 1.7 billion years ago, uranium here started a nuclear chain reaction on its own and ran on and off for hundreds of thousands of years. France found out in 1972, when ore from the mine came up short.',
            fr: 'Il y a environ 1,7 milliard d’années, l’uranium d’ici a lancé tout seul une réaction nucléaire en chaîne, par intermittence, pendant des centaines de milliers d’années. La France l’a découvert en 1972, quand du minerai de la mine s’est révélé appauvri.' } },
  251: { country: 'Belize', lat: 17.3157, lng: -87.5348, wiki: 'Great_Blue_Hole', wikiFr: 'Grand trou bleu',
    name: { en: 'Great Blue Hole', fr: 'Grand trou bleu' },
    text: { en: 'A near-perfect circle in a reef, 318 m across and 124 m deep. It was a dry cave in the ice age, and the rising sea flooded it.',
            fr: 'Un cercle presque parfait dans un récif, de 318 m de large et 124 m de profondeur. C’était une grotte à sec pendant l’ère glaciaire ; la mer en montant l’a noyée.' } },
};

export function curioFor(day) {
  return Object.prototype.hasOwnProperty.call(CURIOS, day) ? { day: Number(day), ...CURIOS[day] } : null;
}

// Up to 100, losing 1 point per 20 km: the Pin Drop rate, with no country half.
export function curioScore(km) {
  if (!isFinite(km) || km < 0) return 0;
  return Math.max(0, 100 - Math.round(km / CURIO_KM_PER_PT));
}

export function curioWikiUrl(c, lang) {
  if (lang === 'fr') {
    const t = c.wikiFr || c.wiki.replace(/_/g, ' ');
    return `https://fr.wikipedia.org/w/index.php?search=${encodeURIComponent(t)}&go=Go`;
  }
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(c.wiki).replace(/%2C/g, ',')}`;
}
