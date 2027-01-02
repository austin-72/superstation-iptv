'use strict';
/**
 * Which films, series and channels are for children (3.2.0): what a kids profile gets, and "Kids & family" for everyone.
 *
 * A provider's category says little: "Kids" and "Animation" hold cartoons for grown-ups and violent anime beside the
 * preschool ones, and half of the well-known children's films are in "New Added". So, the surest thing first:
 *   1. a known age rating (it.c: lib/catalog.js certLevel; the household's limit for the profile is looked at there).
 *      Ratings say who it can't harm, not who it's for: PG is on "Jaws" and "Columbo", and "all ages" in half of Europe
 *      on every love story — what's frightening, about crime or war, or such a drama, isn't for children all the same.
 *   2. TMDB's keywords, and who made it or first showed it ("adult animation", Adult Swim; "preschool", Nick Jr.)
 *   3. a name people know (the lists below: only for what has no rating)
 *   4. TMDB's genres: "Kids" and "Family" are said of children's titles, "Animation" isn't
 *   5. the provider's category, last — alone only for a title nothing else is known of
 * In doubt about something for grown-ups it's left out; an ordinary children's title with no rating stays.
 *
 * verdict(it, { lvl, m, titles }) → 1: for children · 0: nothing says so · -1: not for them.
 *   lvl: its age rating's level (-1: none) · m: TMDB's details kept for it (kw keywords, nw networks, co companies)
 *   titles(name): the film or series a channel is named after ("24/7 Rick and Morty"), or null
 */
const ASCII = /^[\x00-\x7f]*$/;
const plain = (s) => {
  s = String(s || '').toLowerCase();
  // (Most names, and three times as quick.)
  if (ASCII.test(s)) return s.replace(/&/g, ' and ').replace(/['`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
  return plainAny(s);
};
const plainAny = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’`´.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');

/** Names → a test: "name" is that name, "name*" anything that begins with it. */
function names(text) {
  const whole = new Set(), starts = new Map();
  for (const raw of text.split(/[,\n]/)) {
    const star = /\*\s*$/.test(raw), n = plain(raw);
    if (!n) continue;
    if (!star) { whole.add(n); continue; }
    const w = n.split(' ')[0];
    if (!starts.has(w)) starts.set(w, []);
    starts.get(w).push(n);
  }
  return (p) => whole.has(p) || (starts.get(p.split(' ')[0]) || []).some((n) => p === n || p.startsWith(n + ' '));
}

// Known everywhere as for children, with a genre at TMDB (or none) that doesn't say so. (Only for what has no rating.)
const FOR = names(`
  Ojamajo Doremi*, Taiko no Tatsujin*, Pokemon*, Pokémon*, Digimon*, Beyblade*, Yo-kai Watch*, Doraemon*, Hamtaro, Bakugan*, Inazuma Eleven*, Shin-chan Movie, Maya the Bee*, Heidi*, Moomin*, Anpanman*, Pretty Cure*, Cardcaptor Sakura*, Sailor Moon*, Yu-Gi-Oh*,
  Bluey*, Peppa Pig*, Paw Patrol*, Cocomelon*, Blippi*, Pinkfong*, Baby Shark*, Super Simple Songs, ChuChu TV*, Chu Chu TV*, Little Baby Bum*, Little Einsteins, Little Bear, Little People, Bob the Builder*, Thomas and Friends*, Thomas the Tank Engine*, Postman Pat*, Fireman Sam*, Pingu*, Teletubbies*, In the Night Garden, Bing, Hey Duggee, Octonauts*, Go Jetters, Numberblocks, Alphablocks, Colourblocks, Sarah and Duck, Shaun the Sheep*, Timmy Time, Wallace and Gromit*, Ben and Hollys Little Kingdom, Peter Rabbit*, Topsy and Tim, Mr Tumble*, Something Special, Justins House, Twirlywoos, Tractor Ted*, Noddy*, Paddington*, Winnie the Pooh*, The Many Adventures of Winnie the Pooh, Barney and Friends, Sesame Street*, Muppet Babies*, The Muppet*, Fraggle Rock*, Bear in the Big Blue House, Blues Clues*, Dora the Explorer*, Dora and Friends*, Go Diego Go, Wonder Pets*, Bubble Guppies, Team Umizoomi, Backyardigans, Blaze and the Monster Machines, Shimmer and Shine, Rusty Rivets, Abby Hatcher, Ryans Mystery Playdate, Ryans World*, Top Wing, Baby Shark*, Santiago of the Seas, Gabbys Dollhouse*, Ms Rachel*, Caillou*, Franklin, Franklin and Friends, Max and Ruby, Arthur, Clifford the Big Red Dog*, Curious George*, Daniel Tigers Neighborhood, Mister Rogers Neighborhood, Dinosaur Train, Wild Kratts, Odd Squad, Super Why, Sid the Science Kid, Cyberchase, WordGirl, WordWorld, Martha Speaks, Molly of Denali, Pinkalicious and Peterrific, Splash and Bubbles, Donkey Hodie, Elinor Wonders Why, Alma's Way, Xavier Riddle*, Magic School Bus*, Reading Rainbow, Bill Nye the Science Guy, StoryBots*, Ask the StoryBots, Word Party*, Trash Truck, Llama Llama, Mighty Express, Chip and Potato, Hilda, Puffin Rock*, True and the Rainbow Kingdom, Beat Bugs, Mother Goose Club, Motown Magic, Super Monsters, Rhyme Time Town, StarBeam*, Go Dog Go, Ada Twist Scientist, Karmas World, City of Ghosts, Waffles and Mochi, Octonauts*, Spirit Riding Free, Super Wings, Robocar Poli, Tayo the Little Bus, Pororo*, Pucca, Larva, Oddbods, Booba, Masha and the Bear*, Simon, Molang, Grizzy and the Lemmings, Trotro, Tchoupi*, Didou, Petit Ours Brun, Oui-Oui, Barbapapa, Babar*, Sam le pompier, Miraculous*, Totally Spies*, Code Lyoko, Marsupilami*, Asterix*, Lucky Luke, The Smurfs*, Smurfs*, Tintin, Adventures of Tintin,
  Mickey Mouse*, Mickeys*, Mickey and*, Minnies*, Donald Duck*, Goof Troop, Goofy Movie*, DuckTales*, Duck Tales*, Chip n Dale*, TaleSpin, Darkwing Duck, Gummi Bears*, Jake and the Never Land Pirates, Sofia the First*, Elena of Avalor*, Doc McStuffins*, Puppy Dog Pals, Lion Guard*, Timon and Pumbaa, Handy Manny, Special Agent Oso, Jungle Junction, Vampirina, Fancy Nancy, Bluey*, Spidey and His Amazing Friends, Marvel Spidey*, TOTS, Mira Royal Detective, Eureka, Firebuds, Alices Wonderland Bakery, SuperKitties, Minnies Bow-Toons, Tangled*, Rapunzels Tangled Adventure, Big Hero 6*, Star vs the Forces of Evil, Gravity Falls, Phineas and Ferb*, Milo Murphys Law, Big City Greens*, Amphibia, The Owl House, Wander Over Yonder, The 7D, Pickle and Peanut, Recess*, Pepper Ann, Doug*, The Proud Family*, Kim Possible*, Lilo and Stitch*, American Dragon Jake Long, Hannah Montana*, Wizards of Waverly Place*, Wizards Beyond Waverly Place, Suite Life*, Thats So Raven, Ravens Home, Lizzie McGuire*, Even Stevens*, Phil of the Future, Good Luck Charlie*, Austin and Ally, Jessie, Dog with a Blog, Liv and Maddie, Girl Meets World, KC Undercover, Bunkd*, Andi Mack, Stuck in the Middle, Sydney to the Max, Gabby Duran*, Shake It Up*, ANT Farm, Kickin It, Lab Rats*, Mighty Med, Gamers Guide to Pretty Much Everything, High School Musical*, Descendants*, Zombies, Camp Rock*, Teen Beach*, Halloweentown*, Twitches*, Bizaardvark, Coop and Cami*,
  SpongeBob*, Sponge Bob*, Rugrats*, Hey Arnold*, Wild Thornberrys*, Rocket Power, CatDog, Rockos Modern Life, Angry Beavers, Aaahh Real Monsters, As Told by Ginger, Fairly OddParents*, Fairly Odd*, Danny Phantom, Jimmy Neutron*, Adventures of Jimmy Neutron*, ChalkZone, My Life as a Teenage Robot, Avatar The Last Airbender*, Avatar, Legend of Korra, El Tigre*, Mighty B, Penguins of Madagascar*, Kung Fu Panda*, Tuff Puppy, Sanjay and Craig, Harvey Beaks, Loud House*, Casagrandes*, Pig Goat Banana Cricket, Breadwinners, Middlemost Post, Kamp Koral*, Patrick Star Show, Big Nate*, Monster High*, iCarly, Victorious, Zoey 101, Drake and Josh*, Neds Declassified*, Big Time Rush*, Henry Danger*, Danger Force, Thundermans*, Game Shakers, Nicky Ricky Dicky and Dawn, Sam and Cat, True Jackson VP, Unfabulous, Kenan and Kel, Clarissa Explains It All, Are You Afraid of the Dark*, All That, Knight Squad, Power Rangers*, Mighty Morphin Power Rangers*, Teenage Mutant Ninja Turtles*, TMNT*, Rise of the Teenage Mutant Ninja Turtles*,
  Tom and Jerry*, Tom y Jerry*, Looney Tunes*, New Looney Tunes, Looney Tunes Show, Bugs Bunny*, Baby Looney Tunes, Tiny Toon*, Animaniacs*, Pinky and the Brain, Scooby Doo*, Whats New Scooby Doo*, A Pup Named Scooby Doo, Be Cool Scooby Doo, Scooby Doo and*, New Scooby Doo*, Scoobynatural, Flintstones*, The Jetsons*, Yogi Bear*, Yogis*, Top Cat*, Huckleberry Hound*, Wacky Races*, Popeye*, Pink Panther, Pink Panther Show, Garfield*, Inspector Gadget*, Woody Woodpecker*, Mr Magoo, Casper*, Felix the Cat*, Care Bears*, My Little Pony*, Strawberry Shortcake*, Rainbow Brite, Polly Pocket*, Barbie*, LOL Surprise*, Littlest Pet Shop*, Trolls*, Dexters Laboratory, Powerpuff Girls*, Johnny Bravo, Cow and Chicken, I Am Weasel, Courage the Cowardly Dog, Ed Edd n Eddy, Codename Kids Next Door, Grim Adventures of Billy and Mandy, Fosters Home for Imaginary Friends, Camp Lazlo, My Gym Partners a Monkey, Chowder, Flapjack, Marvelous Misadventures of Flapjack, Adventure Time*, Regular Show*, Amazing World of Gumball*, Wonderfully Weird World of Gumball, We Bare Bears*, We Baby Bears, Steven Universe*, Clarence, Uncle Grandpa, Craig of the Creek*, Apple and Onion, Summer Camp Island, Over the Garden Wall, Infinity Train, Unikitty, Mighty Magiswords, Ben 10*, Generator Rex, Samurai Jack, Teen Titans Go*, Teen Titans*, DC Super Hero Girls*, Super Friends*, Batwheels, Batman The Brave and the Bold*, Batman The Animated Series, Krypto the Superdog, Justice League Action, Justice League Unlimited, Static Shock, Spider-Man, Spectacular Spider-Man, Marvels Ultimate Spider-Man, Ultimate Spider-Man, Marvels Spider-Man, X-Men The Animated Series, Marvel Super Hero Squad*, Super Hero Squad Show, Avengers Assemble, Marvels Avengers*, Transformers Rescue Bots*, Transformers, Transformers EarthSpark, Transformers Prime, Transformers Animated, ThunderCats*, He-Man*, She-Ra*, Voltron*, Star Wars The Clone Wars, Star Wars Rebels, Star Wars Resistance, Star Wars Young Jedi Adventures*, Star Wars Forces of Destiny, LEGO*, Ninjago*, Legends of Chima*, Nexo Knights, Hot Wheels*, Sonic X, Sonic Boom, Sonic Prime, Sonic Underground, Adventures of Sonic the Hedgehog, Mario, Super Mario Bros Super Show, Pac-Man*, Kirby*, Angry Birds*, Minecraft*, Skylanders Academy, Talking Tom*, Jackie Chan Adventures, Xiaolin Showdown, Xiaolin Chronicles, Martin Mystery, Jackie Chan Adventures, Johnny Test*, Atomic Betty, Total Drama*, Total DramaRama, 6teen, Arthur and the Invisibles*, Horrid Henry*, Horrible Histories*, Dennis the Menace*, Danger Mouse*, Count Duckula, Bananas in Pyjamas, The Wiggles*, Wiggles*, Play School, Round the Twist, H2O Just Add Water, Mako Mermaids*, Dance Academy, The Next Step, Life with Derek, Lost in Oz, Just Add Magic*, Worst Witch*, Tracy Beaker*, Dumping Ground, Danny and Mick, Dino Dana, Dino Dan, Dragons Race to the Edge, Dragons Riders of Berk, DreamWorks Dragons*, Dragons Rescue Riders*, Boss Baby*, The Croods*, Dawn of the Croods, Home Adventures with Tip and Oh, Trollhunters*, 3Below*, Wizards Tales of Arcadia, Dragon Prince, Carmen Sandiego*, Where on Earth Is Carmen Sandiego, Kipo and the Age of Wonderbeasts, Hello Ninja, Pinky Malinky, Glitch Techs, Niko and the Sword of Light, Gigantosaurus*, My Knight and Me, Raccoons, Berenstain Bears*, Popples, Rolie Polie Olie, Dave and Ava, Wild Brain*, Life with Louie, Freakazoid, Extreme Ghostbusters, Loonatics Unleashed, Max Steel, Legion of Super Heroes, Batman Beyond, New Batman Adventures, Gargoyles, Zenimation, Disneys*,
  Harry Potter and the Philosophers Stone, Harry Potter and the Sorcerers Stone, Harry Potter and the Chamber of Secrets, Mr Bean, Mr Bean The Animated Series, Mr Beans Holiday, Home Alone*, Matilda*, Babe, Beethoven*, Air Bud*, Stuart Little*, Free Willy*, Elf, The Grinch*, How the Grinch Stole Christmas*, The Santa Clause*, Miracle on 34th Street, Mary Poppins*, The Sound of Music, Annie, Willy Wonka*, Wonka, Charlie and the Chocolate Factory, The Princess Diaries*, The Parent Trap, Freaky Friday, Cheaper by the Dozen*, Night at the Museum*, Honey I Shrunk the Kids, Honey I Blew Up the Kid, Nanny McPhee*, Doctor Dolittle, Dr Dolittle*, Diary of a Wimpy Kid*, Alvin and the Chipmunks*, The Muppets*, Paddington*, Lassie*, Herbie*, The Love Bug, Spy Kids*, The Karate Kid, The NeverEnding Story*, E T the Extra-Terrestrial, Wonder, Enola, Flow, My Neighbor Totoro, Kikis Delivery Service, Ponyo, Porco Rosso, Nausicaä of the Valley of the Wind, Who Framed Roger Rabbit, Corpse Bride, Megamind*, Monster Pets*, Hotel Transylvania*, Straight Outta Nowhere Scooby Doo*, Justin and the Knights of Valour, Secret Magic Control Agency, A Cat in Paris, Monkey King Hero Is Back, Robot Dreams, Captain Tsubasa*, Star Wars The Bad Batch, The Bad Batch, Star Wars Tales*, Boy Meets World, Bewitched, Percy Jackson*, My Adventures with Superman, Marvels Hulk and the Agents of SMASH, Wolverine and the X-Men, Iron Man Armored Adventures, Villainous, Mako Island of Secrets, Anne with an E, Anne of Green Gables*, Little House on the Prairie*, Full House, Fuller House, ALF, Heartland, Goosebumps*, James Bond Jr, A Town Called Panic, Justice League, Marvel Disk Wars*, The Pirates of Dark Water, Dinosaur Planet, Dinosaur Revolution, Tom and Jerry Kids*, Emilys Wonder Lab, Once Upon a Time Life, Danger Force, Pippi Longstocking*, The Secret World of Arrietty, Arrietty, Castle in the Sky, The Cat Returns, Whisper of the Heart, Howls Moving Castle, Spirited Away, Scooby Doo 2*, Pokemon Detective Pikachu, KPop Demon Hunters, The Mitchells vs the Machines, The Adventures of Tintin
`);

// Drawn, and in a cartoon or anime category, but for grown-ups or older teenagers. (Only for what has no rating; a channel
// called after one always.)
const NOT = names(`
  Rick and Morty*, Family Guy*, American Dad*, South Park*, Simpsons Treehouse*, Futurama*, Bobs Burgers*, King of the Hill*, Archer, BoJack Horseman, Big Mouth*, Human Resources, F Is for Family, Paradise PD, Brickleberry, Disenchantment*, Inside Job, Solar Opposites*, Final Space, Close Enough, Harley Quinn, Hazbin*, Helluva Boss, Invincible*, Arcane*, Love Death and Robots, Castlevania*, Primal, Blood of Zeus, Blue Eye Samurai, Cyberpunk*, The Midnight Gospel, Tuca and Bertie, Undone, Beavis and Butt-Head*, Daria*, Celebrity Deathmatch, Aeon Flux, Drawn Together*, Clone High*, Duncanville, Bless the Harts, The Great North, Central Park, Bordertown, Son of Zorn, Our Cartoon President, TripTank, Moonbeam City, Party Legends, Lazor Wulf, Squidbillies*, Aqua Teen Hunger Force*, Aqua Teen*, Robot Chicken*, Metalocalypse*, The Venture Bros*, The Boondocks*, Boondocks, Mr Pickles*, Superjail*, Smiling Friends, Samurai Champloo, Sealab 2021, Harvey Birdman*, Space Ghost Coast to Coast, 12 oz Mouse, Off the Air, Moral Orel, Happy Tree Friends*, Ugly Americans, The PJs, PJs, The Critic, Duckman, Dr Katz*, Spawn*, Todd McFarlanes Spawn, Vixen, Creature Commandos, Marvel Zombies, Common Side Effects, Pantheon, Scavengers Reign, The Legend of Vox Machina, Mighty Nein, Agent Elvis, Farzar, Hoops, Mulligan, Praise Petey, Digman, Krapopolis, Grimsburg, Koala Man, Strange Planet, Ten Year Old Tom, Fairfax, The Freak Brothers, HouseBroken, Q-Force, Chicago Party Aunt, Santa Inc, MODOK, Hit-Monkey, Marvels Hit-Monkey, Sausage Party*, Dilbert, Neighbors from Hell, Allen Gregory, Napoleon Dynamite, Unsupervised, Black Dynamite, Lucas Bros Moving Co, Golan the Insatiable, Major Lazer, Greatest Party Story Ever, Triptank, Shaun Micallefs*, Adult Swim*, Toonami*, Crunchyroll*,
  Fate Zero*, Fate Stay Night*, Girls und Panzer*, Gall Force*, Chrono Crusade*, School Rumble*, Burst Angel*, Initial D*, Riding Bean, Project A-ko*, Moyashimon*, Princess Principal*, Senran Kagura*, King Star King*, Armored Trooper Votoms*, Dota Dragons Blood*, Attack on Titan*, Shingeki no Kyojin*, Demon Slayer*, Kimetsu no Yaiba*, Jujutsu Kaisen*, The Seven Deadly Sins*, Nanatsu no Taizai*, Death Note*, Chainsaw Man*, Tokyo Ghoul*, One Punch Man*, One-Punch Man*, Naruto*, Boruto*, Bleach*, Hunter x Hunter*, Fullmetal Alchemist*, Full Metal Alchemist*, Berserk*, Hellsing*, Elfen Lied, High School DxD*, High School of the Dead*, Highschool of the Dead*, Prison School*, Devilman*, Parasyte*, Akame ga Kill*, Black Clover*, Fairy Tail*, Sword Art Online*, Neon Genesis Evangelion*, Evangelion*, Cowboy Bebop*, Ghost in the Shell*, Akira, Perfect Blue, Paprika, Ninja Scroll*, Vampire Hunter D*, Fist of the North Star*, JoJos Bizarre Adventure*, Steel Ball Run*, Baki*, Kengan Ashura*, Vinland Saga*, Code Geass*, Record of Ragnarok*, Goblin Slayer*, Redo of Healer*, Mushoku Tensei*, Overlord, Re Zero*, Konosuba*, Solo Leveling*, Dan Da Dan*, Dandadan*, Hells Paradise*, Mob Psycho 100*, Fire Force*, Dr Stone*, My Hero Academia*, Tokyo Revengers*, Kakegurui*, Rent a Girlfriend*, Domestic Girlfriend*, Darling in the Franxx, Danganronpa*, Future Diary*, Another, Monster, Psycho Pass*, Black Lagoon*, Claymore, Dorohedoro, Gantz*, Afro Samurai*, Basilisk*, Trigun*, Inuyasha*, Yu Yu Hakusho*, Rurouni Kenshin*, Samurai X*, Gintama*, Food Wars*, No Guns Life, Gibiate, Listeners, Otaku no Video, The God of High School, Kill la Kill*, The Promised Neverland*, Made in Abyss*, Banana Fish, Beastars, High-Rise Invasion, Deadman Wonderland, Angel Beats*, Steins Gate*, Classroom of the Elite*, Uzaki-chan*, My Dress-Up Darling*, Dont Toy with Me Miss Nagatoro*, The Cannonball Run*, The Fresh Prince of Bel-Air, Ninja Kamui, Adventure Time Fionna and Cake, Little Johnny The Movie, The Ranch, Frasier, Raising Hope, The Nanny, That 70s Show, Dallas, Fatmagul*, Step Sisters, Grave of the Fireflies, Princess Mononoke, Heavy Metal*, Fritz the Cat*, Watership Down, Brad Neelys*, Apollo Gauntlet, Minoriteam, Popetown, WTF 101, House of Cosbys, The Animatrix, The World of Stainboy, The Ripping Friends, Mary and Max, Persepolis, Waltz with Bashir, Isle of Dogs, Anomalisa, Loving Vincent, A Scanner Darkly, Team America*, Beowulf, 9
`);

// Rated for everybody (TV-PG, "6"), and about who sleeps with whom, or people hitting each other.
const RACY = names(`
  Desperate Housewives*, Dirty Sexy Money*, Married with Children*, Absolutely Fabulous*, Ghost Adventures*, Singles Inferno*, 90 Day*, Sexy Beasts*, Love Island*, The Bachelor*, The Bachelorette*, Bachelor in Paradise*, Too Hot to Handle*, Temptation Island*, Love Is Blind*, Naked Attraction*, Big Brother*, Jersey Shore*, The Real Housewives*, Keeping Up with the Kardashians*, The Kardashians*, WWE*, WWF*, AEW*, UFC*, TNA*, Cops, Cheaters, Jerry Springer*, Three's Company, Three and a Half Men, Two and a Half Men, Skam*, Contempt, La Notte
`);

// Channels: the ones for children, whatever category the provider has them in, and the ones that aren't though they're in "Kids".
// (The whole name, with a number, a place or "+1" after it: "Nick Jr. Too", "Disney XD East", "Kids Channel 4".)
const TAIL = '(?: (?:\\d{1,2}|too|east|west|national|usa|us|uk|ca|canada|au|ie|nl|inter|international|astro|h|tv|channel|network|english|not 24h|plus ?\\d|hd|fhd|sd|4k|24 7))*';
const CHANNEL = new RegExp('^(?:24 7 )?(?:nick(?:elodeon)?(?: ?(?:jr|junior|toons))?|nicktoons|teen ?nick|cbeebies|bbc \\d cbeebies|cbbc|bbc \\d cbbc|cartoon(?:ito| network)|cartonito|boomerang|boomrang|disney(?: (?:channel|jr|junior|xd|kids))?|la chaine disney|baby ?tv|baby ?first|duck ?tv|jim ?jam|moonbug(?: kids)?|cocomelon|tiny pop|pop max|treehouse|ytv|tele ?toon|family (?:jr|junior)|universal kids|pbs kids|sky kids|rte (?:jr|junior)|abc kids(?: [a-z]+)?|discovery kids|loo ?loo kids|kids|kids channel|kids and family|starz kids and family|starz kids|hbo family|cartoon rewind|metv toons|wild ?brain|gulli|tiji|toggo|super rtl|kika|clan|rai yoyo|boing|minimini|zappelin|ketnet|mini mini|zoo ?moo)' + TAIL + '$');
const GROWN_CHANNEL = /^(?:24 7 )?(?:comedy central(?: .*)?|mtv(?: .*)?|abc spark|cbc(?: .*)?|adult swim(?: .*)?|crunchyroll(?: .*)?|corner gas|tru ?tv|freeform(?: .*)?|bbc 3(?: .*)?|dawsons creek|gogglebox|splitting up together|see dad run|mad as hell|carnival eats|girl meets farm)$/;

const KID_NET = /^(?:cartoon network|nickelodeon|nick jr|nicktoons|disney channel|disney junior|disney xd|playhouse disney|cbeebies|cbbc|citv|milkshake|pbs kids|treehouse tv|tvokids|teletoon|boomerang|cartoonito|universal kids|discovery kids|qubo|kids wb|fox kids|4kids tv|kika|gulli|piwi|tiji|tfou|okoo|zouzous|clan|super3|boing|rai yoyo|k2|frisbee|ketnet|zapp(?:elin)?|minimini|abc kids|abc me|babytv|hop|nhk e|tooniverse|ebs|youtube kids)(?: .*)?$/;
const GROWN_NET = /^(?:adult swim|comedy central|fx|fxx|hbo|hbo max|showtime|cinemax|starz|amc|mtv|mtv2|spike|crunchyroll|shudder|playboy tv|at x)$/;
const KID_STUDIO = /^(?:pixar|walt disney (?:animation studios|productions|feature animation)|disneytoon studios|illumination(?: entertainment)?|dreamworks animation(?: television)?|aardman(?: animations)?|nickelodeon (?:movies|animation studio)|cartoon network studios|hanna barbera.*|warner bros cartoons|studio ghibli|spin master.*)$/;
const GROWN_WORD = /\b(?:adult animation|adult cartoon|adult humou?r|for adults|nudity|erotic\w*|hentai|ecchi|harem|sex(?:ual\w*)?|porn\w*|gore|gory|splatter|slasher|rape|prostitut\w*|serial killer|drug (?:use|abuse|dealer|trafficking|addiction)|torture|brutal\w*|seinen|josei|dark comedy|black comedy|satirical|raunchy|profanity|extreme violence|graphic violence|cannibal\w*|psychopath)\b/i;
const TEEN_WORD = /\b(?:shounen|shonen|isekai|gang(?:ster)?s?|mafia|zombies?|vampire hunter|assassin|murder|revenge|death|suicide|war|violence|blood|demon(?:s| hunter)?|psychological|cyberpunk|post-apocalyptic future|dystopia)\b/i;
const KID_WORD = /\b(?:preschool\w*|toddlers?|kodomo|children s? ?(?:cartoon|show|tv|television|series|program\w*|book)|children|for (?:kids|children)|kids|nursery rhymes?|educational|talking (?:dog|animal|train|car)|toys? comes? to life|puppet\w*|playful)\b/i;

// Mainland Europe's "all ages", and 6 to 10: on most dramas and love stories too, unlike "G" and "U".
const EUROPE = /^(?:tp|al|apta|aa|btl|c8|t|från .*|k-?\d|e \d+|\d{1,2}\+?)$/i;
const HARD = new Set(['Horror', 'Thriller', 'Crime', 'War', 'Politics', 'War & Politics', 'Talk', 'News', 'Soap']);
const MURDER = new Set(['Horror', 'Thriller', 'War', 'Politics', 'War & Politics', 'Talk', 'News', 'Soap', 'Drama', 'Mystery', 'Romance']);
const LOVE = new Set(['Drama', 'Romance', 'Reality', 'Soap']);
const OLDER = new Set(['Drama', 'Romance', 'Reality', 'Documentary', 'Mystery', 'History', 'Western', 'Music']);
const PLAY = new Set(['Fantasy', 'Adventure', 'Science Fiction', 'Action']);
const KID_CATEGORY = /(^|[^a-z])(kids?|children|childrens|cartoons?|junior|jr|toons?|baby|babies|preschool|enfants?|niños|infantil|kinder|bambini|barn)([^a-z]|$)/i;
const ANIME_CATEGORY = /(^|[^a-z])(animes?|manga)([^a-z]|$)/i;
const has = (list, set) => { for (const x of list) if (set.has(x)) return true; return false; };
const some = (list, re) => { for (const x of list || []) if (re.test(plain(x))) return true; return false; };

// A Japanese name in our letters ("Kaze no Otome", "Hikari Densetsu Specials"): words of nothing but its syllables. Of a plain() name.
const SYLLABLES = /^(?:(?:[kstnhmyrwgzjdbpf]|sh|ch|ts|[kgnhmrbp]y)?[aeiou]{1,2}|n(?![aeiouy])|(?:kk|tt|pp|ss|cch|tch|ssh)y?[aeiou]{1,2})+$/;
const LINKING = /^(?:no|wa|wo|ga|ni|kun|san|chan|sama|demo|dake|desu|tachi|hen)$/, EXTRA = / (?:ova|ona|picture drama|specials?)\b/;
const ENGLISH = /^(?:time|home|made|make|maker|game|name|mouse|house|babe|dance|season|before|base|tune|dino|dora|dana|hero|ninja|banana|tomato|potato|koala|panda|pirate|nature|future|adventure|safari|bike|cake|cute|rose|nose|juice|noise|horse|goose|moose|choose|zone|bone|cave|wave|save|move|love|dove|nine|mine|wise|rise|hope|rope|joke|snake|take|wake|gate|date|hide|ride|side|tide|wide|here|there|where|more|some|come|one|are|see|too|you|moo|boo|zoo|baa|papa|mama|dodo|yoyo|bebe|bibi|momo|kiki|mimi|lulu|titi|toto|kika|pororo|tayo)$/;
function japanese(p) {
  if (/ (?:ova|ona|picture drama)$/.test(p)) return true; // (only anime has those)
  const extra = EXTRA.test(p), w = p.replace(EXTRA, '').split(' ').filter((x) => x && !/^\d+$/.test(x));
  if (w.length < 2) return false;
  let n = 0, long = 0, link = 0;
  for (const x of w) {
    if (!SYLLABLES.test(x) || ENGLISH.test(x)) continue;
    if (x.length > 1) n++;
    if (LINKING.test(x)) link++; else if (x.length > 3) long++;
  }
  const part = n / w.length;
  return (part >= 0.6 && (long > 1 || (link > 0 && long > 0))) || (extra && long > 0 && part >= 0.3);
}

function verdict(it, o = {}) {
  if (!it || it.adult) return -1;
  const lvl = o.lvl === undefined ? -1 : o.lvl;
  if (it.t === 'live' || it.t === 'radio') return channel(it, o);
  if (it.t !== 'movie' && it.t !== 'show' && it.t !== 'episode') return it.kids ? 1 : 0;
  const G = it.gn || [], family = G.includes('Family') || G.includes('Kids'), drawn = G.includes('Animation');
  // 1. Its rating. (15 and up: never. "All ages" may be a cooking programme, or the news.)
  if (lvl >= 3) return -1;
  const m = o.m || null, kw = m && m.kw, hard = has(G, HARD);
  // (For a child, as far as what comes first goes: the rest of what a rating allows — a cooking programme, an old Western — is there after it.)
  const place = KID_CATEGORY.test(it.rg || it.g || '');
  if ((lvl === 0 || lvl === 1) && !family && !drawn) {
    const p = plain(it.n);
    if (RACY(p)) return -1;
    if (FOR(p)) return 1;
    // (A caper is fine — "The Pink Panther", "The A-Team" — a murder isn't.)
    if (hard && !(!has(G, MURDER) && (has(G, PLAY) || G.includes('Comedy')))) return -1;
    if (!place && EUROPE.test(String(it.c).trim()) && has(G, LOVE)) return -1;
  }
  if ((lvl === 0 || lvl === 1) && drawn && !G.includes('Kids') && NOT(plain(it.n))) return 0; // ("Naruto" is TV-PG: allowed, but not what a child is shown first)
  if (lvl === 0 || lvl === 1) return drawn || G.includes('Kids') || (family && (it.t === 'movie' || lvl === 0 || place)) || (place && !hard && !has(G, OLDER)) ? 1 : 0;
  // (12 to 14: only where a parent set the limit that high. The provider's word counts there, as before.)
  if (lvl === 2) return it.kids ? 1 : 0;
  if (!it.kids && !family && !drawn) return 0; // (most of a catalogue: nothing more to find out)
  const sc = it.sc || [], p = plain(it.n);
  // 2. Said to be for grown-ups.
  if (some(kw, GROWN_WORD)) return -1;
  if (NOT(p)) return -1;
  if (FOR(p) && lvl < 2) return 1;
  const kidNet = m && m.nw ? some(m.nw, KID_NET) : sc.includes('n:nick') || sc.includes('n:disney') || sc.includes('n:cartoon');
  if (m && some(m.nw, GROWN_NET)) return -1;
  if (sc.includes('n:comedycentral') || sc.includes('n:fx') || sc.includes('n:mtv') || sc.includes('n:crunchyroll')) return G.includes('Kids') ? 1 : -1;
  const anime = sc.includes('g:anime') || ANIME_CATEGORY.test(it.rg || it.g || '') || (m && m.ol === 'ja' && drawn);
  // 4. Its genres.
  if (family) {
    if (G.includes('Kids') && !hard) return 1;
    if (drawn && !hard) return 1;
    if (hard) return (it.kids && it.t === 'movie' && !G.includes('Thriller') && !G.includes('War')) || (drawn && !G.includes('Horror')) ? 1 : 0;
    // (Series "for the family" are also soaps and dramas about one; so are half the comedies.)
    if (it.kids) return it.t === 'show' && !place && has(G, new Set(['Drama', 'Romance', 'Reality', 'Documentary', 'Western'])) ? 0 : 1;
    // (Live action nobody calls a children's title, for the family: a film of adventure or magic. A drama or a comedy about one isn't.)
    return it.t === 'movie' && has(G, PLAY) && !has(G, OLDER) ? 1 : 0;
  }
  if (hard) return -1;
  if (drawn) {
    if (kidNet || (!G.includes('Drama') && (m ? some(m.co, KID_STUDIO) : ['st:pixar', 'st:illumination', 'st:disneyanim', 'st:dreamworks'].some((x) => sc.includes(x))))) return 1;
    if (some(kw, KID_WORD) && !some(kw, TEEN_WORD)) return 1;
    if (anime || some(kw, TEEN_WORD) || has(G, new Set(['Romance', 'Drama', 'Mystery', 'Documentary', 'History']))) return -1;
    // (Drawn, TMDB doesn't say "Kids" or "Family", no rating: one that many know would have been in the lists above.)
    // (Little known, or an old cartoon: the provider's word for it. "Kids" holds a good many of Adult Swim's too.)
    if (place) return (it.vo || 0) < 20 || (it.y && it.y < (it.t === 'movie' ? 1970 : 1998)) ? 1 : -1;
    return 0; // ("Animation" as a category: cartoons for anybody)
  }
  // 5. The category alone: enough for a title nothing is known of, or one TMDB says nothing against.
  // (Not with a Japanese name: of those in children's categories that TMDB does know, one in fifteen is for children.)
  if (!G.length) return (place || it.kids) && !anime && !japanese(p) ? 1 : 0;
  return place && !has(G, OLDER) && (it.vo || 0) < 150 ? 1 : 0;
}

/** What a channel is named after: "24/7 THE POND WARS CARTOONS" → "pond wars". */
const named = (n) => plain(n).replace(/^24 7 /, '').replace(/^the /, '').replace(/ (?:hd|fhd|uhd|4k|sd|raw)$/, '').replace(/ (?:cartoons?|classic|show|\d{1,2})$/, '');

/** A channel: its own name, then what it's named after ("24/7 …" shows one series all day), then its category. */
function channel(it, o) {
  const p = plain(it.n).replace(/ (?:hd|fhd|uhd|4k|sd|raw)$/, '');
  if (it.ev || it.rn || (/disney ?\+/i.test(it.n) && !/kids/i.test(it.n))) return it.kids ? 1 : 0; // (events, and all of a streaming service, aren't by their name)
  if (CHANNEL.test(p)) return 1;
  if (GROWN_CHANNEL.test(p)) return -1;
  if (!it.kids) return 0;
  const bare = named(it.n);
  if (NOT(bare) || NOT(p)) return -1;
  if (FOR(bare) || FOR(p)) return 1;
  // (Several series can have the name: one of them for children is enough, in a category that says so.)
  const same = (o.titles && bare.length > 2 && o.titles(bare)) || [];
  return !same.length || same.filter((x) => o.of(x) === 1 || !(x.gn || []).length).length ? 1 : -1; // (each asked about: the caller goes by their ratings)
}

/**
 * A children's title everybody knows, that TMDB calls "Kids" too, with a high rating from somewhere ("Tom & Jerry Kids": 12;
 * a "Blippi" with 16): the rating is a mistake. Not when it's one of the well-looked-after ones (TV-14, PG-13, R …).
 */
const wrongRating = (it) => !it.adult && (it.gn || []).includes('Kids') && !(it.gn || []).some((g) => HARD.has(g)) && /^\d{1,2}\+?$/.test(String(it.c).trim()) && FOR(plain(it.n));

/** With no rating, for an ordinary profile with an age limit: what such a limit is there to keep out, by its kind. max: 0 or 1 (children), 2 (teenagers: horror). */
const GRIM = new Set(['Horror', 'Thriller', 'Crime', 'War', 'War & Politics']);
const grim = (it, max) => { const G = it.gn || []; return max < 2 ? has(G, GRIM) && !G.includes('Family') && !G.includes('Kids') : G.includes('Horror') && !G.includes('Family') && !G.includes('Kids'); };

/** Channels for the very young, who have nothing else at night: what's on there isn't looked at. (A clip called as a crime series is.) */
const LITTLE = /\b(?:baby|babyfirst|jr|junior|jim ?jam|duck ?tv|cbeebies|pbs kids|tiny pop|toddler|preschool|playhouse)\b/;
/** What cartoon channels are called at night. */
const NIGHT = /^(?:adult swim|as smalls|toonami|off the air|attack on titan|demon slayer|jujutsu kaisen|chainsaw man|eric andre|tim and eric|infomercials?$|paid programm?ing$)/;
/** And the comedies between them, when the lists don't have them. (With a rating there, that counts.) */
const SITCOM = /^(?:friends|big bang theory|two and a half men|office|seinfeld|mom|george lopez|my name is earl)$/;

/**
 * Which of a channel's programmes (in order: [{ s, e, t }]) aren't for children: "Cartoon Network" has comedies for
 * grown-ups on from the evening, and "BBC 3 CBBC" is BBC Three at night. known(name) → 1: the lists have a series of that
 * name and it's one a child may see, -1: only ones it may not, by their rating; 0: none. What has no name here goes with what's
 * around it: between two for grown-ups, it is too. Gives a Set of the programmes, or null when there's nothing to leave out.
 */
function grownOn(name, list, known) {
  if (LITTLE.test(plain(name))) return null;
  const out = new Set();
  let since = null; // (not known what they are, since one for grown-ups)
  for (const p of list) {
    const n = named(p.t), k = NOT(n) || NIGHT.test(n) ? -1 : FOR(n) ? 1 : known(p.t) || (SITCOM.test(n) ? -1 : 0);
    if (k < 0) { if (since) for (const x of since) out.add(x); out.add(p); since = []; }
    else if (k > 0) since = null;
    else if (since) since.push(p);
  }
  return out.size ? out : null;
}

module.exports = { verdict, grim, wrongRating, plain, japanese, named, grownOn, isKnown: FOR, isGrown: NOT };
