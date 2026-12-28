/** Three stickers per country, in the order they are slapped on. */
export type ResidenceStickerSet = readonly [string, string, string]

/** Where the sticker files live under public/. Fetched by URL when shown, never bundled. */
export const RESIDENCE_STICKER_DIR = '/residence-stickers'

/**
 * Three local stickers appear around the mascot when a resident picks their
 * country during sign-up. Keep this map independent of the hero so
 * the design-system Assets page can list the same art.
 * Art generated, never drawn in code. The first 20 approved by Konrad, 2026-11-15
 * (TASK-24899). Aleks picked CN, HK, TW, JP, SG and MY on 2026-12-14 (TASK-25995).
 * Konrad approved the expanded 50-country set on 2026-12-22 (TASK-25314).
 * Aleks picked PA, KZ, CR, CZ, GR and MK on 2026-12-28 (TASK-26132).
 * The lake outline in mk-ohridsko-ezero follows map data from OpenStreetMap contributors.
 */
export const RESIDENCE_STICKERS: Readonly<Record<string, ResidenceStickerSet>> = {
    AR: ['ar-mate.webp', 'ar-sol.webp', 'ar-alfajor.webp'],
    BR: ['br-brigadeiro.webp', 'br-tucano.webp', 'br-coxinha.webp'],
    US: ['us-hotdog.webp', 'us-baseball.webp', 'us-liberty.webp'],
    ES: ['es-churros.webp', 'es-botijo.webp', 'es-tortilla.webp'],
    PY: ['py-chipa.webp', 'py-terere.webp', 'py-lapacho.webp'],
    MX: ['mx-taco.webp', 'mx-ajolote.webp', 'mx-pinata.webp'],
    PT: ['pt-sardinha.webp', 'pt-andorinha.webp', 'pt-nata.webp'],
    DE: ['de-brezel.webp', 'de-gartenzwerg.webp', 'de-schultuete.webp'],
    CO: ['co-arepa.webp', 'co-tinto.webp', 'co-mariposa.webp'],
    PH: ['ph-jeepney.webp', 'ph-videoke.webp', 'ph-halohalo.webp'],
    FR: ['fr-croissant.webp', 'fr-baguette.webp', 'fr-fromage.webp'],
    NG: ['ng-jollof.webp', 'ng-agama.webp', 'ng-suya.webp'],
    PE: ['pe-alpaca.webp', 'pe-papa.webp', 'pe-ceviche.webp'],
    ID: ['id-kucing.webp', 'id-bakso.webp', 'id-kok.webp'],
    IT: ['it-pizza.webp', 'it-gelato.webp', 'it-moka.webp'],
    AO: ['ao-jindungo.webp', 'ao-basquete.webp', 'ao-palanca.webp'],
    UY: ['uy-tero.webp', 'uy-termo.webp', 'uy-chivito.webp'],
    CL: ['cl-quiltro.webp', 'cl-copihue.webp', 'cl-empanada.webp'],
    BO: ['bo-llama.webp', 'bo-saltena.webp', 'bo-flamenco.webp'],
    VE: ['ve-guacamaya.webp', 've-tequeno.webp', 've-arepa.webp'],
    CN: ['cn-xiongmao.webp', 'cn-jiaozi.webp', 'cn-denglong.webp'],
    HK: ['hk-daantaat.webp', 'hk-hoityun.webp', 'hk-dingding.webp'],
    TW: ['tw-zhenzhunaicha.webp', 'tw-heixiong.webp', 'tw-lanbaituo.webp'],
    JP: ['jp-sushi.webp', 'jp-fuji.webp', 'jp-manekineko.webp'],
    SG: ['sg-chillicrab.webp', 'sg-otter.webp', 'sg-orchid.webp'],
    MY: ['my-nasilemak.webp', 'my-tapir.webp', 'my-wau.webp'],
    GB: ['gb-buttered-crumpet.webp', 'gb-robin.webp', 'gb-red-telephone-box.webp'],
    BD: ['bd-fuchka.webp', 'bd-bengal-tiger.webp', 'bd-cycle-rickshaw.webp'],
    PL: ['pl-pierog.webp', 'pl-bocian.webp', 'pl-smok-wawelski.webp'],
    CA: ['ca-butter-tart.webp', 'ca-beaver.webp', 'ca-hockey-puck.webp'],
    IN: ['in-jalebi.webp', 'in-indian-peafowl.webp', 'in-auto-rickshaw.webp'],
    AU: ['au-lamington.webp', 'au-kookaburra.webp', 'au-sydney-opera-house.webp'],
    RO: ['ro-papanasi.webp', 'ro-dalmatian-pelican.webp', 'ro-mocanita-steam-train.webp'],
    TH: ['th-mango-sticky-rice.webp', 'th-siamese-fighting-fish.webp', 'th-tuk-tuk.webp'],
    NL: ['nl-stroopwafel.webp', 'nl-tulip.webp', 'nl-bakfiets.webp'],
    AT: ['at-apfelstrudel.webp', 'at-edelweiss.webp', 'at-riesenrad.webp'],
    DZ: ['dz-fennec.webp', 'dz-deglet-nour.webp', 'dz-timgad-arch.webp'],
    EG: ['eg-koshari.webp', 'eg-felucca.webp', 'eg-jerboa.webp'],
    LT: ['lt-saltibarsciai.webp', 'lt-baltic-amber.webp', 'lt-trakai-island-castle.webp'],
    CH: ['ch-rosti.webp', 'ch-alpine-marmot.webp', 'ch-alphorn.webp'],
    KE: ['ke-kiondo-basket.webp', 'ke-lilac-breasted-roller.webp', 'ke-matatu.webp'],
    PK: ['pk-sindhri-mango.webp', 'pk-indus-river-dolphin.webp', 'pk-truck-art-lorry.webp'],
    TR: ['tr-simit.webp', 'tr-van-cat.webp', 'tr-cappadocia-balloon.webp'],
    MO: ['mo-macanese-egg-tart.webp', 'mo-black-faced-spoonbill.webp', 'mo-triciclo-pedicab.webp'],
    VN: ['vn-banh-mi.webp', 'vn-red-shanked-douc.webp', 'vn-hoi-an-lantern.webp'],
    HN: ['hn-baleada.webp', 'hn-scarlet-macaw.webp', 'hn-lenca-pottery-jar.webp'],
    AE: ['ae-luqaimat.webp', 'ae-arabian-oryx.webp', 'ae-dubai-creek-abra.webp'],
    UA: ['ua-kyiv-cake.webp', 'ua-chestnut-blossom.webp', 'ua-bandura.webp'],
    RU: ['ru-samovar.webp', 'ru-baikal-seal.webp', 'ru-balalaika.webp'],
    EC: ['ec-blue-footed-booby.webp', 'ec-paja-toquilla-hat.webp', 'ec-bolon-de-verde.webp'],
    PA: ['pa-barco-canal.webp', 'pa-rana-dorada.webp', 'pa-diablo-rojo.webp'],
    KZ: ['kz-saiga.webp', 'kz-baursak.webp', 'kz-kiiz-ui.webp'],
    CR: ['cr-perezoso.webp', 'cr-carreta.webp', 'cr-chorreador.webp'],
    CZ: ['cz-orloj.webp', 'cz-lev.webp', 'cz-kolac.webp'],
    GR: ['gr-amforeas.webp', 'gr-gyros.webp', 'gr-anemomylos.webp'],
    MK: ['mk-ajvar.webp', 'mk-ris.webp', 'mk-ohridsko-ezero.webp'],
}

export function residenceStickerSrc(file: string): string {
    return `${RESIDENCE_STICKER_DIR}/${file}`
}
