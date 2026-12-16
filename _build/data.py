# Source data for ideas.json (snow globe pool) and bundles.json (hidden "make it a bundle" items).
# Run: python3 data.py  -> writes ../ideas.json, ../bundles.json, fetch_spec.json

import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# id, name, price, cat, note, url, extra (isbn / ol query / direct img)
CATALOG = [
 (2,"Rag Company Eagle Edgeless towels",24,"car","Plush, edgeless, scratch-free drying","https://theragcompany.com/products/eagle-edgeless-500",{}),
 (3,"Frank Whittle biography",33,"aero","The man who invented the turbojet","https://www.thriftbooks.com/w/air-commodore-sir-frank-whittle-the-man-who-invented-the-turbo-jet_robert-l-evans/53197435/",{"olq":"Frank Whittle Evans"}),
 (5,"Norlan whisky glass",32,"s","Double-wall glass built for nosing","https://norlanglass.com/products/norlan-whisky-glass",{}),
 (6,"Bergeon spring bar tool",26,"watch","The Swiss strap-swapping tool","https://www.watchbuys.com/store/pc/Bergeon-6767-F-Spring-Bar-Tool-p6228.htm",{}),
 (7,"ThermoWorks ThermoPop 2",31,"cook","Fast, pocketable thermometer","https://www.thermoworks.com/RT301WA",{}),
 (8,"C.S. Lewis, God in the Dock",20,"book","Lewis essays on faith and reason","https://www.barnesandnoble.com/w/god-in-the-dock-c-s-lewis/1118054626",{"olq":"God in the Dock Lewis"}),
 (9,"GlenDronach 15 Revival",115,"s","Sherry-cask richness, no medicinal peat","https://www.totalwine.com/spirits/scotch/single-malt/glendronach-15-year-revival-single-malt-scotch-whisky/p/2126253946",{}),
 (10,"TECHING DM122 mini turbofan kit",129,"aero","Working metal turbofan model kit","https://motionrc.com/products/teching-dm122-mini-turbofan-engine-model-kit-tec-dm122",{}),
 (11,"LEGO Technic Porsche 911 GT3 R",150,"car","AO Racing 'Rexy' livery","https://www.lego.com/en-us/product/porsche-911-gt3-r-rexy-ao-racing-car-42224",{}),
 (12,"Adam's Graphene Ceramic Spray kit",63,"car","Spray-on graphene protection","https://adamspolishes.com/products/graphene-ceramic-spray-coating%E2%84%A2-advanced-basic-kit",{}),
 (13,"SDRplay RSP1B radio",140,"space","Listen in on satellites and aircraft","https://www.sdrplay.com/rsp1B",{}),
 (14,"LILYGO T-Deck Plus",71,"tech","Pocket ESP32 terminal with LoRa + GPS","https://lilygo.cc/en-cn/products/t-deck-plus",{}),
 (15,"Thermapen ONE",74,"cook","One-second reads, the pro standard","https://www.thermoworks.com/thermapen/",{}),
 (16,"WOLF British Racing watch roll",95,"watch","Single-watch travel roll","https://www.abt.com/WOLF-1834-British-Racing-Single-Watch-Roll-in-Black-529080/p/211544.html",{}),
 (17,"DirtFish $500 gift card",500,"car","Rally school in Snoqualmie","https://drive.dirtfish.com/gift-cards/",{}),
 (18,"GlenDronach 18 Allardice",290,"s","Old-school Oloroso depth","https://www.totalwine.com/spirits/scotch/single-malt/glendronach-18-year-single-malt-scotch-whisky/p/2126254198",{}),
 (19,"Rupes BigFoot Mark III polisher",450,"car","Long-throw polisher, a detailer favorite","https://chemicalguys.com/products/rupes-bigfoot-lhr15-markiii-random-orbital-polisher",{}),
 (20,"LEGO Technic McLaren MCL39",230,"car","Big-scale Technic F1 build","https://www.lego.com/McLarenF1",{}),
 (21,"TECHING DM121 turbofan kit",399,"aero","Bigger civil turbofan that really spins","https://motionrc.com/products/teching-dm121-civil-turbofan-engine-model-kit-tec-dm121",{}),
 (24,"Shun Premier 8\" chef's knife",175,"cook","Hammered Damascus workhorse","https://cutleryandmore.com/collections/hybrid-handle-knives/products/shun-premier-chefs-knife-16639",{}),
 (25,"DirtFish one-day rally program",2699,"car","A full day sliding rally cars","https://drive.dirtfish.com/drive/drive-now/",{}),
 (26,"Highland Park 25",950,"s","Orkney heather-honey treasure","https://mainstreetliquor.com/products/highland-park-25-year-old",{}),
 (27,"Rupes BigFoot Mark V LUX kit",761,"car","Top-tier polisher kit","https://www.detailedimage.com/Rupes-M62/BigFoot-LHR15-Mark-V-Polisher-Kit-P3676/LUX-S2/",{}),
 (28,"Hamilton Khaki Aviation Day Date",1125,"watch","Pilot watch with day-date","https://www.hamiltonwatch.com/en-us/h64635140-khaki-aviation-auto.html",{}),
 (29,"Unistellar Odyssey telescope",2599,"space","Smart telescope, app-driven","https://shop.unistellar.com/products/odyssey",{}),
 (30,"Ooni Koda 2 Max pizza oven",1299,"cook","Big gas pizza oven","https://ooni.com/products/ooni-koda-2-max",{}),
 (31,"Casio G-Shock GA-2100 CasiOak",117,"watch","The octagon G-Shock","https://www.bestbuy.com/product/casio-g-shock-analog-digital-eco-cloth-strap-dial-quartz-ga-2100bce-1a-200m-mens-watch-black/CXZY499T8J",{}),
 (32,"Bulova Lunar Pilot chronograph",452,"watch","Apollo 15 chronograph reissue","https://longislandwatch.com/products/bulova-lunar-pilot-chronograph-45mm-with-black-dial-and-nylon-strap-96a225",{}),
 (33,"Citizen Promaster Skyhawk A-T",600,"watch","Pilot chronograph, atomic time","https://citizenwatch.com/us/en/product/JY8147-01X.html",{}),
 (35,"Sinn 556 I",1490,"watch","German tool watch, 38.5mm","https://www.watchbuys.com/store/pc/Sinn-556-I-on-Strap-p731.htm",{}),
 (36,"Omega Speedmaster Moonwatch",8700,"watch","The one that went to the Moon","https://www.watchesofswitzerland.com/collections/mens-watches/products/omega-speedmaster-o31032425004001-17332282",{}),
 (37,"Detail Factory boar's hair brushes",25,"car","Ultra-soft detailing brushes","https://www.detailedimage.com/Detail-Factory-M120/Ultra-Soft-Boars-Hair-Brush-Set-P4066/Gray-S1",{}),
 (38,"Mini GT 1:64 Porsche 911 GT3 Touring",18,"car","Pocket-size GT3 Touring","https://www.target.com/p/-/A-1001250372",{}),
 (40,"Stanley Hooker, Not Much of an Engineer",22,"aero","Rolls-Royce jet engine legend's memoir","https://www.barnesandnoble.com/w/not-much-of-an-engineer-stanley-hooker/1100038148",{"olq":"Not Much of an Engineer Hooker"}),
 (41,"Satellite Christmas ornament",3,"space","For the tree, obviously","https://www.target.com/p/christmas-fabric-satellite-ornament-wondershop-8482/-/A-94343051",{}),
 (42,"Raspberry Pi Pico 2 W",7,"tech","Tiny Wi-Fi microcontroller","https://www.sparkfun.com/products/27345",{}),
 (43,"Final Touch whiskey dropper set",22,"s","Add water one drop at a time","https://www.totalwine.com/gifts/accessories/final-touch-whiskey-dropper-set/p/346827920",{}),
 (44,"Barton silicone quick-release strap",25,"watch","Soft silicone, tool-free swaps","https://bartonwatchbands.com/collections/elite-silicone-quick-release/products/army-green-top-black-bottom-elite-silicone",{}),
 (45,"Microplane classic zester",18,"cook","The zester everyone borrows","https://www.target.com/p/-/A-88337174",{}),
 (46,"Rogue lacrosse ball",7,"fit","Knots, meet your match","https://www.roguefitness.com/rogue-lacrosse-balls",{}),
 (47,"Jason Markk shoe cleaning kit",18,"fit","Keep the kicks fresh","https://kith.com/products/jm300110",{}),
 (48,"C.S. Lewis, The Weight of Glory",12,"book","Lewis's finest addresses","https://www.christianbook.com/the-weight-glory-and-other-addresses/c-s-lewis/9780060653200/pd/653205",{"isbn":"9780060653200"}),
 (49,"Porsche ornament, Collector's No. 6",49,"car","Collector's Christmas ornament","https://shop.porsche.com/us/en-US/p/christmas-tree-decorations-collector-s-edition-no-6-christmas-P-WAP0500070RWBS/WAP0500070RWBS",{}),
 (50,"Koch-Chemie X-Mas snow foam",26,"car","Holiday-edition snow foam","https://www.carsupplieswarehouse.com/products/koch-chemie-gentle-snow-foam-xmas",{}),
 (51,"Haynes Audi Quattro rally manual",37,"car","The Group B Quattro, Haynes-style","https://quarto.com/books/9781785212505/audi-quattro-rally-car-enthusiasts-manual",{"isbn":"9781785212505"}),
 (52,"Formula 1: The Official History",35,"car","Every era of F1 in one book","https://www.target.com/p/formula-1-the-official-history-2026-by-maurice-hamilton-hardcover/-/A-1007350916",{"olq":"Formula 1 The Official History Maurice Hamilton"}),
 (53,"Fisher Space Pen, chrome bullet",31,"space","Writes upside down, even in space","https://www.penboutique.com/a/p/products/fisher-space-pen-chrome-bullet-ballpoint-pen",{}),
 (54,"Adafruit MacroPad RP2040 kit",50,"tech","12-key programmable macro pad","https://azcus.digikey.com/en/products/detail/adafruit-industries-llc/5128/14635377",{}),
 (55,"The World Atlas of Whisky",34,"s","Dave Broom's whisky bible","https://www.target.com/p/the-world-atlas-of-whisky-3rd-edition-by-dave-broom-hardcover/-/A-91161106",{"olq":"World Atlas of Whisky Broom"}),
 (56,"Barton Horween leather strap",50,"watch","Horween leather, quick release","https://bartonwatchbands.com/products/black-classic-horween-leather",{}),
 (57,"Kenji López-Alt, The Wok",36,"cook","Every wok technique, explained","https://www.thriftbooks.com/w/the-wok-recipes-and-techniques_j-kenji-lpez-alt/28576950",{"olq":"The Wok Recipes and Techniques Lopez-Alt"}),
 (58,"C.S. Lewis Signature Classics",45,"book","Seven Lewis classics in one set","https://www.harvard.com/book/9780062572547",{"isbn":"9780062572547"}),
 (59,"TriggerPoint GRID foam roller",40,"fit","Recovery after the ruck","https://www.roguefitness.com/the-grid-orange",{}),
 (60,"Filson lined Ragg wool beanie",45,"fit","Warm wool, fleece-lined","https://stagprovisions.com/products/lined-ragg-wool-beanie-charcoal-leather",{}),
 (61,"Bunnahabhain 12",76,"s","Unpeated Islay, nutty and sherried","https://flaviar.com/products/bunnahabhain-12-year-old-750",{}),
 (62,"Rolls-Royce, The Jet Engine",79,"aero","The definitive jet engine text","https://shop.barnesandnoble.com/products/9781119065999",{"isbn":"9781119065999"}),
 (63,"Museum of Flight membership",100,"aero","A year of the Museum of Flight","https://www.museumofflight.org/Become-a-Member/Membership-Levels-and-Benefits",{}),
 (64,"DirtFish $100 gift card",100,"car","A head start on rally school","https://drive.dirtfish.com/gift-cards/",{}),
 (65,"LEGO Lando Norris McLaren helmet",90,"car","Display-ready helmet build","https://www.lego.com/en-us/product/editions-v-43023-43023",{}),
 (66,"MTM Hydro PF22.2 foam cannon",86,"car","Thick snow foam, pro cannon","https://www.carpro-us.com/wash/mtm-hydro-pf22-professional-snow-foam-cannon",{}),
 (67,"Brian Long, Boxster and Cayman 987",51,"car","The 987 deep-dive history","https://www.porchlightbooks.com/product/porsche-boxster--cayman-the-987-series-2004-to-2013--brian-long/isbn/9781787110816",{"isbn":"9781787110816"}),
 (68,"M5Stack CoreS3 dev kit",60,"tech","ESP32-S3 dev kit with camera","https://hackster.io/products/buy/111667",{}),
 (69,"Erika's Originals MN strap",69,"watch","Marine Nationale elastic strap","https://holbensfinewatchbands.com/products/erikas-originals-mystery-strap",{}),
 (70,"Polar H10 heart rate sensor",100,"fit","Gold-standard chest strap HR","https://rei.com/product/163611/polar-h10-heart-rate-sensor",{}),
 (71,"Made In 8\" carbon steel pan",99,"cook","Carbon steel that sears like cast iron","https://madeincookware.com/products/carbon-steel-frying-pan/8-inch",{}),
 (72,"Tovolo sphere ice molds (2)",10,"s","Slow-melting ice spheres","https://tovolo.com/products/ice-molds-copy",{}),
 (74,"Samin Nosrat, Salt Fat Acid Heat",23,"cook","Learn to cook without recipes","https://www.target.com/p/salt-fat-acid-heat-mastering-the-elements-of-good-cooking-by-samin-nosrat-hardcover/-/A-51552053",{"olq":"Salt Fat Acid Heat Nosrat"}),
 (75,"Glencairn crystal glasses (2)",27,"s","The classic nosing glass","https://woodencork.com/products/glencairn-crystal-whiskey-glass-set",{}),
 (76,"Benriner Japanese mandoline",32,"cook","Paper-thin slices, chef staple","https://mtckitchen.com/products/benriner-japanese-mandoline-slicer-classic",{}),
 (77,"King 1000/6000 waterstone",37,"cook","Keeps a good knife razor sharp","https://www.woodcraft.com/products/king-combination-waterstone-8-x-2-x-1-1000-6000-grit",{}),
 (78,"Shun universal saya sheath",40,"cook","Wooden sheath for a chef's knife","https://cutleryandmore.com/collections/shun-knife-storage/products/shun-saya-sheath-universal-38429",{}),
 (79,"Highland Park 12 Viking Honour",55,"s","Gentle, honeyed smoke","https://www.hiproof.com/products/highland-park-12-year-viking-honour-single-malt-scotch-750ml",{}),
 (80,"GlenDronach 12 Original",65,"s","Everyday sherry-cask dram","https://www.totalwine.com/spirits/scotch/single-malt/glendronach-12yr/p/2126254196",{}),
 (81,"Aberlour A'bunadh",100,"s","Cask-strength sherry bomb","https://woodencork.com/collections/single-malt/products/aberlour-abunadh-cask-strength",{}),
 (82,"C.S. Lewis, Present Concerns",9,"book","Lewis on modern life","https://www.target.com/p/present-concerns-by-c-s-lewis-paperback/-/A-51750114",{"olq":"Present Concerns Lewis"}),
 (84,"NASA Space Missions puzzle",17,"space","1,000 pieces of NASA history","https://masterpiecesinc.com/products/nasa-the-space-missions-1000pc-puzzle",{}),
 (85,"Darn Tough hiker crew socks",26,"fit","Merino with a lifetime guarantee","https://rei.com/product/825037/darn-tough-hiker-micro-crew-cushion-socks-mens",{}),
 (86,"LEGO Speed Champions 911 GT3 RS",27,"car","Small-scale GT3 RS build","https://www.lego.com/en-us/product/porsche-911-gt3-rs-super-car-77239",{}),
 (87,"Will Larson, An Elegant Puzzle",35,"book","Systems for engineering management","https://mitpressbookstore.mit.edu/book/9781732265189",{"isbn":"9781732265189"}),
 (88,"Barton sailcloth strap",36,"watch","Sailcloth, quick release","https://bartonwatchbands.com/products/black-sailcloth-quick-release",{}),
 (89,"Solo Stove roasting sticks (4)",51,"lake","S'mores at the lake","https://www.solostove.com/en-us/p/sticks",{}),
 (90,"Sea to Summit 20L dry bag",55,"lake","Keeps gear dry on the water","https://www.rei.com/product/220526/sea-to-summit-big-river-dry-bag-20-l",{}),
 (91,"Olight i3T 2 EOS flashlight",27,"fit","Tiny 300-lumen EDC light","https://www.olight.com/store/i3t-2-small-edc-flashlight",{}),
 (93,"Rogue leather lifting straps",30,"fit","Grip for heavy pulls","https://www.roguefitness.com/rogue-leather-lifting-straps?sku=RL0002-BK",{}),
 (94,"Rogue SR-1 speed rope",35,"fit","Fast bearing speed rope","https://www.roguefitness.com/rogue-sr-1-regular-handle-bearing-speed-rope-color-series?sku=AD0061-2",{}),
 (97,"Columbia Watertight II rain jacket",63,"fit","Packable PNW rain shell","https://www.backcountry.com/columbia-watertight-jacket-mens?skid=COL001C-COLNAVA",{}),
 (98,"Merkur 34C safety razor",65,"fit","Classic heavy safety razor","https://www.target.com/p/merkur-34c-heavy-duty-safety-razor/-/A-1007764860",{}),
 (99,"CIVIVI Elementum II knife",65,"fit","Button-lock EDC folder","https://www.bladehq.com/item--CIVIVI-Elementum-II-Button-Lock--177973",{}),
 (100,"Astronaut ice cream sandwich",5,"space","Freeze-dried nostalgia","https://www.museumofflightstore.org/gifts/space-gifts/astronaut-vanilla-ice-cream-sandwich.html",{}),
 (101,"Boeing SLS jet snowflake ornament",13,"aero","Museum of Flight ornament","https://www.museumofflightstore.org/boeing-sls-2026-jet-snowflake-ornament.html",{}),
 (102,"Metal Earth Saturn V model",13,"space","Steel Saturn V with gantry","https://www.museumofflightstore.org/gifts/space-gifts/apollo-saturn-v-with-gantry-metal-earth-model-kit-toys245195.html",{}),
 (103,"SR-71 Blackbird print",14,"aero","Small SR-71 illustration","https://www.museumofflightstore.org/home-office/posters-prints/lockheed-sr-71-blackbird-small-illustration.html",{}),
 (104,"NASA vector socks",15,"space","NASA logo socks","https://www.museumofflightstore.org/gifts/space-gifts/black-nasa-vector-socks.html",{}),
 (105,"Ben Rich, Skunk Works",23,"aero","Inside Lockheed's secret projects","https://www.barnesandnoble.com/w/skunk-works-leo-janos/1124718130",{"olq":"Skunk Works Ben Rich"}),
 (106,"John D. Clark, Ignition!",35,"aero","Rocket-fuel history, very funny","https://www.barnesandnoble.com/w/ignition-john-d-clark/1103164169",{"olq":"Ignition informal history liquid rocket propellants"}),
 (107,"RTL-SDR L-band patch antenna",60,"space","Pull in Inmarsat and Iridium","https://www.rtl-sdr.com/product/rtl-sdr-blog-l-band-1525-1637-inmarsat-to-iridium-patch-antenna-set",{}),
 (108,"LEGO Technic NASA Artemis SLS",60,"space","Artemis rocket, Technic-style","https://www.lego.com/en-us/product/42221",{}),
 (109,"Drop MiTo Godspeed keycaps",79,"tech","Apollo-inspired keycaps","https://drop.com/buy/drop-mito-mt3-godspeed-custom-keycap-set",{}),
 (110,"Porsche wash sponge",13,"car","Official Porsche wash sponge","https://shop.porsche.com/us/en-US/p/porsche-sponge-00004400096-B/00004400096",{}),
 (111,"CarPro IronX iron remover",20,"car","The 'bleeding' iron remover","https://www.carsupplieswarehouse.com/collections/exterior-car-detailing-kits/products/car-ironx",{}),
 (112,"Ross Brawn, Total Competition",16,"car","F1 strategy from Ross Brawn","https://www.walmart.com/ip/55831683",{"olq":"Total Competition Ross Brawn"}),
 (113,"Ross Bentley, Speed Secrets",18,"car","Classic driving technique book","https://www.target.com/p/speed-secrets-by-ross-bentley-paperback/-/A-77664431",{"olq":"Speed Secrets Ross Bentley"}),
 (114,"Cold-weather PDR glue sticks",25,"car","Dent-repair glue for cold days","https://www.kecotabs.com/products/pdr-glue-sticks-yellow-10pk",{}),
 (115,"NOCO GENIUS1 battery maintainer",30,"car","Keeps the battery topped up","https://www.homedepot.com/p/NOCO-GENIUS-GENIUS1-1-Amp-Direct-Mount-Onboard-12V-Charger-Maintainer-and-Battery-Desulfator-with-Temperature-Compensation-GENIUS1/314914591",{}),
 (116,"Bburago 1:43 McLaren MCL39",32,"car","Lando's MCL39 in 1:43","https://store.mclaren.com/us/en/mclaren-mastercard-f1-2025-lando-norris-mcl39-1-43-scale-model/701243660001801.html",{}),
 (117,"Dents classic leather driving gloves",100,"car","Hairsheep leather, cut-out knuckles","https://www.dents.co.uk/products/men-s-classic-shorter-finger-leather-driving-gloves",{}),
 (118,"Group B rally history book",59,"car","Rise and fall of Group B","https://www.abebooks.com/Group-Rise-Fall-Rallyings-Wildest-Cars/31543276907/bd",{"olq":"Group B rise and fall of rallying's wildest cars"}),
 (119,"2027 Porsche calendar",65,"car","Twelve months of Porsche","https://shop.porsche.com/us/en-US/p/2027-porsche-calendar-in-special-packaging-P-WAP09200226KAL/WAP09200226KAL",{}),
 (120,"Porsche Classic tire pressure gauge",84,"car","Classic gauge in a leather case","https://shop.porsche.com/us/en-US/p/tyre-pressure-gauge-with-leather-case-for-all-porsche-models-91172220200-B/91172220200",{}),
 (121,"KECO 3\" PDR knockdown",60,"car","Polished-tip PDR knockdown","https://kecotabs.com/products/keco-aluminum-3-knockdown-striker-with-polished-tip",{}),
]

# Accessory-type catalog ideas: used as fallback complements for gifts without a curated bundle.
ACC = {2,5,7,12,37,41,42,43,45,47,50,55,57,66,72,74,75,77,78,84,89,90,91,93,100,101,109,110,111,115,120}

# New hidden items (only shown in bundle pop-ups). key -> fields
B = {
 "fbj-noodles": dict(name="Fly By Jing Chili Crisp Noodles",price=30,url="https://flybyjing.com/products/original-chili-crisp-noodles",note="Noodles made for that chili crisp",pools=["food"]),
 "fbj-zhong": dict(name="Fly By Jing Sweet + Spicy Chili Sauce",price=30,url="https://flybyjing.com/products/zhong-dumpling-sauce",note="The Zhong dumpling sauce",pools=["food"]),
 "mila-xlb": dict(name="MìLà Classic Pork Soup Dumplings",price=40,url="https://eatmila.com/products/classic-pork-xiao-long-bao",note="Bellevue-born xiao long bao",pools=["food"]),
 "momo-noodles": dict(name="Momofuku Soy & Scallion Noodles (4)",price=12,url="https://shop.momofuku.com/products/soy-and-scallion-noodles-4-packs",note="Quick noodles, add chili crisp",pools=["food"]),
 "tonys-holiday": dict(name="Tony's Coffee Holiday Blend",price=18.5,url="https://www.tonyscoffee.com/product/holiday-blend/",note="Fill the new mug with Tony's",pools=["coffee"],img="https://www.tonyscoffee.com/wp-content/uploads/2022/11/Tonys_12oz_HolidayBlend_2026_site.png"),
 "aeropress": dict(name="AeroPress Original coffee maker",price=40,url="https://aeropress.com/products/aeropress-coffee-maker",note="Great cup in about two minutes",pools=["coffee"]),
 "timemore-c3s": dict(name="Timemore Chestnut C3S hand grinder",price=89,url="https://www.timemore.com/products/timemore-chestnut-c3s-jet-black",note="Fresh grounds, no counter space",pools=["coffee"]),
 "casino-royale": dict(name="Ian Fleming, Casino Royale",price=19,url="https://mitpressbookstore.mit.edu/book/9780063298521",note="The Bond that started it all",pools=["book"],isbn="9780063298521"),
 "tg-lanyard": dict(name="Tanner Goods Key Lanyard",price=60,url="https://www.tannergoods.com/products/key-lanyard-saddle-tan",note="Bridle leather to match the wallet",pools=["edc"]),
 "airtag": dict(name="Apple AirTag",price=29,url="https://www.apple.com/airtag/",note="Clip it on the keys, never lose them",pools=["edc"]),
 "timex-strap": dict(name="Timex 20mm slip-thru strap",price=29,url="https://timex.com/products/20mm-fabric-slip-thru-double-layer-strap-tw7c07000",note="Official Weekender strap swap",pools=[]),
 "lego-rb20": dict(name="LEGO Speed Champions Red Bull RB20",price=27,url="https://www.lego.com/en-us/product/77243",note="Red Bull's 2024 F1 car in bricks",pools=["f1"]),
 "cap-nfc": dict(name="M5Stack Cap CC1101 & NFC",price=19,url="https://shop.m5stack.com/products/cap-cc1101-nfc-for-cardputer",note="Sub-GHz radio + NFC for the Cardputer",pools=[]),
 "cap-lora": dict(name="M5Stack Cap LoRa-1262",price=15,url="https://shop.m5stack.com/products/cap-lora-1262-for-cardputer-adv-sx1262-atgm336h",note="LoRa mesh + GPS for the Cardputer",pools=[]),
 "sandisk-64": dict(name="SanDisk Extreme microSD card",price=24,url="https://www.sandisk.com/products/memory-cards/microsd-cards/sandisk-extreme-uhs-i-microsd?sku=SDSQXAH-064G-GN6MA",note="Room for apps and firmware (get 64GB)",pools=["tech"]),
 "moon-strap": dict(name="MoonSwatch Velcro strap (Moon)",price=42,url="https://www.swatch.com/en-us/mission-to-the-moon-velcro-strap-acso33m100/ACSO33M100.html",note="Official Mission to the Moon strap",pools=[],img="https://static.swatch.com/images/product/ACSO33M100/sa130/ACSO33M100_sa130_er003m.png"),
 "fz-vgm": dict(name="Flipper Zero Video Game Module",price=49,url="https://flipper.net/products/video-game-module-for-flipper-zero",note="Raspberry Pi-powered add-on",pools=[]),
 "fz-case": dict(name="Flipper Zero silicone case",price=15,url="https://flipper.net/products/flipper-silicone-case",note="Official protective case",pools=[]),
 "fz-screen": dict(name="Flipper Zero screen protectors",price=7.5,url="https://flipper.net/products/screen-protector-for-flipper-zero",note="Keep the screen scratch-free",pools=[]),
 "prx-strap": dict(name="Tissot PRX 40mm rubber strap",price=60,url="https://www.tissotwatches.com/en-us/T852048462.html",note="Official quick-release rubber strap",pools=[]),
 "wolf-winder": dict(name="WOLF Cub single watch winder",price=399,url="https://www.abt.com/Wolf-1834-Cub-Single-Watch-Winder-with-Cover-in-Black-461103/p/213158.html",note="Keeps the automatic wound",pools=[]),
 "f1-hoodie": dict(name="Formula 1 x Pacsun Racing Line hoodie",price=63,url="https://www.pacsun.com/formula-1/x-pacsun-racing-line-hoodie-0102251.html",note="Matches the F1 socks",pools=["f1"]),
 "fj-hat": dict(name="Fjällräven 1960 Logo Hat",price=65,url="https://www.fjallraven.com/us/en-us/men/accessories/caps-hats-beanies/1960-logo-hat/",note="Lambswool hat to go with the parka",pools=["winter"],img="https://www.fjallraven.com/4ab8ab/globalassets/catalogs/fjallraven/f7/f781/f78142/f161/1960_logo_hat_78142-161_a_main_fjr2.jpg?width=624&height=624&rmode=BoxPad&bgcolor=fff&quality=100"),
 "hestra-tricot": dict(name="Hestra Deerskin Wool Tricot gloves",price=145,url="https://www.hestragloves.us/products/deerskin-wool-tricot-storm-chocolate",note="Swedish deerskin-and-wool gloves",pools=["winter"]),
 "511-hydration": dict(name="5.11 PC Convertible Hydration Carrier",price=60,url="https://www.511tactical.com/pc-convertible-hydration-carrier.html",note="Clips onto the TacTec vest",pools=[]),
}

# Catalog ideas moved into the hidden bundle pool (removed from the snow globe).
MOVED = {6,16,44,46,52,53,59,69,70,85,104,112,116}
NO_PHOTO = {19,41,109}
MOVED_POOLS = {6:["watch"],16:["watch"],44:["watch"],69:["watch"],46:["fit"],59:["fit"],70:["fit"],85:["fit","winter"],
               52:["f1","book"],112:["f1","book"],116:["f1"],53:["space","edc"],104:["space"]}
MOVED_NOTES = {6:"Swap straps without scratches",16:"Travel roll for the watch",44:"Tool-free strap swap (get 18mm)",
               69:"Comfy elastic strap, fits 20mm",46:"Knots, meet your match",59:"Recovery after rucking",
               70:"Track heart rate on the ruck",85:"Merino rucking socks, lifetime warranty",52:"Every F1 era in one book",
               112:"F1 strategy from Ross Brawn",116:"Lando's MCL39 in 1:43",53:"Writes upside down, even in space",104:"NASA logo socks"}

# Curated bundles for gifts already on the list. Matched by Notion page id first, then by name keywords (in order).
FOR = [
 dict(ids=["434621d7-ffb7-81bd-8455-c5ecedca7289"],match=["fly by jing","chili crisp"],items=["fbj-noodles","mila-xlb","fbj-zhong","momo-noodles"]),
 dict(ids=["434621d7-ffb7-81e1-b42a-c43719705b5f"],match=["tony's coffee","tonys coffee","canoe diner"],items=["tonys-holiday","aeropress","timemore-c3s"]),
 dict(ids=["434621d7-ffb7-81b6-83f7-dd3e5bb009e9"],match=["casio royale","ae1200","ae-1200"],items=["c44","c6","casino-royale"]),
 dict(ids=["434621d7-ffb7-8141-b268-dda7cf7edaf5"],match=["tanner goods","cardholder","card holder"],items=["tg-lanyard","airtag","c53"]),
 dict(ids=["434621d7-ffb7-81cd-b39f-c8ea9302ee49"],match=["timex weekender","weekender"],items=["timex-strap","c69","c16"]),
 dict(ids=["434621d7-ffb7-81a8-8339-fa75fc58f0ce"],match=["newey","how to build a car"],items=["lego-rb20","c112","c52"]),
 dict(ids=["434621d7-ffb7-8190-aa97-d45422a8e8db"],match=["cardputer"],items=["cap-nfc","cap-lora","sandisk-64"]),
 dict(ids=["434621d7-ffb7-8151-a4c4-d4f997aecfa8"],match=["moonswatch","mission to the moon"],items=["moon-strap","c53","c104"]),
 dict(ids=["434621d7-ffb7-815d-aa11-d1fbc2dc6264"],match=["flipper"],items=["fz-vgm","fz-case","fz-screen"]),
 dict(ids=["434621d7-ffb7-8191-b4ab-eb5fb6072402"],match=["tissot","prx"],items=["prx-strap","wolf-winder","c16"]),
 dict(ids=["434621d7-ffb7-817d-93e2-df38c4b79269"],match=["pacsun","f1 x","formula 1 x"],items=["f1-hoodie","c116","lego-rb20"]),
 dict(ids=["434621d7-ffb7-81a6-8f1e-f56d569de0e8"],match=["fjällräven","fjallraven","nuuk"],items=["fj-hat","hestra-tricot","c85"]),
 dict(ids=["434621d7-ffb7-81cb-8d54-f873c1ef3ae5"],match=["vest plate","weight plate","plate pair"],items=["c59","c46","c70","511-hydration"]),
 dict(ids=["434621d7-ffb7-8103-a995-db7f478249f5"],match=["tactec","weight vest"],items=["511-hydration","c85","c70","c59"]),
]

KEYWORDS = {
 "watch":["watch","casio","timex","seiko","tissot","swatch","omega","hamilton","citizen","bulova","sinn","g-shock","rolex","tudor","garmin"],
 "coffee":["coffee","espresso","mug","aeropress","grinder","beans"],
 "food":["chili","crisp","sauce","noodle","ramen","dumpling","wok","knife","pan","cook","thermapen","oven","pizza","spice"],
 "f1":["f1","formula","mclaren","red bull","ferrari","porsche","rally","lego","newey","racing","gt3","car","dirtfish"],
 "tech":["flipper","m5stack","raspberry","pico","esp32","arduino","sdr","keyboard","cardputer","t-deck","macropad","keycap"],
 "fit":["vest","plate","ruck","rogue","kettlebell","dumbbell","pull-up","pullup","fitness","running","shoe","foam roller","heart rate","5.11"],
 "space":["nasa","space","moon","apollo","saturn","artemis","rocket","telescope","satellite","astronaut","jet","aviation","boeing"],
 "edc":["wallet","cardholder","card holder","keychain","pocket knife","flashlight","edc","leather"],
 "winter":["parka","jacket","coat","beanie","hat","gloves","fleece","fjällräven","fjallraven","filson","patagonia","arc'teryx","socks"],
 "s":["scotch","whisky","whiskey","bourbon","glendronach","highland park","bunnahabhain","aberlour","lagavulin","glencairn"],
 "book":["book","novel","lewis","biography"],
}
CAT2POOL = {"watch":"watch","car":"f1","aero":"space","space":"space","tech":"tech","cook":"food","s":"s","book":"book","fit":"fit","lake":"winter"}

def build():
    ideas=[]; hidden={}
    for (i,name,price,cat,note,url,extra) in CATALOG:
        rec=dict(id=i,name=name,price=price,cat=cat,note=note,url=url,img=f"ideas/{i}.jpg")
        if i in ACC: rec["acc"]=1
        if i in NO_PHOTO: continue
        if i in MOVED:
            hidden[f"c{i}"]=dict(name=name,price=price,url=url,img=f"ideas/{i}.jpg",note=MOVED_NOTES.get(i,note),pools=MOVED_POOLS.get(i,[]))
        else:
            ideas.append(rec)
    for k,v in B.items():
        hidden[k]=dict(name=v["name"],price=v["price"],url=v["url"],img=f"bundles/{k}.jpg",note=v["note"],pools=v["pools"])
    bundles=dict(version=1,items=hidden,forGifts=[dict(ids=f["ids"],match=f["match"],items=f["items"]) for f in FOR],
                 keywords=KEYWORDS,catPool=CAT2POOL)
    with open(os.path.join(ROOT,"ideas.json"),"w") as fh: json.dump(dict(version=1,ideas=ideas),fh,ensure_ascii=False,separators=(",",":"))
    with open(os.path.join(ROOT,"bundles.json"),"w") as fh: json.dump(bundles,fh,ensure_ascii=False,separators=(",",":"))
    # fetch spec: every catalog image (moved ones too) + every new bundle image
    spec=[]
    for (i,name,price,cat,note,url,extra) in CATALOG:
        s=dict(key=str(i),dir="ideas",url=url,name=name); s.update(extra); spec.append(s)
    for k,v in B.items():
        s=dict(key=k,dir="bundles",url=v["url"],name=v["name"])
        for f in ("img","isbn","olq"):
            if f in v: s[f]=v[f]
        spec.append(s)
    with open(os.path.join(HERE,"fetch_spec.json"),"w") as fh: json.dump(spec,fh,ensure_ascii=False,indent=0)
    # sanity
    keys=set(hidden)
    for f in FOR:
        for it in f["items"]: assert it in keys, it
    print("ideas",len(ideas),"hidden",len(hidden),"spec",len(spec))

if __name__=="__main__": build()
