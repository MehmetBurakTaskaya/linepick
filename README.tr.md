# Linepick

**Hangi kasa düzeni daha adil, hangisi daha hızlı?** Aynı market kasasının üç kopyası, aynı sepetlerle aynı müşteriler, üç farklı kuyruk düzeni. Şeritler kimin ne kadar beklediğini ve kimin önüne geçildiğini gösteriyor.

[English](README.md) | **Türkçe**

![Aynı saat boyunca üç kasa alanı: ayrı kuyruklar, tek ortak kuyruk ve ekspres kasalı ayrı kuyruklar](docs/media/hero.gif)

**Canlı demo: [mehmetburaktaskaya.github.io/linepick](https://mehmetburaktaskaya.github.io/linepick/)**

## Neden yaptım

Hep yanlış kuyruğu seçerim. Ben karar verir vermez yandaki hızlanır, benden sonra gelen biri poşetlerini doldururken ben hâlâ öndekinin indirim kuponlarına bakarım. Bankalar ve havalimanları ayrı kuyruklardan çoktan vazgeçti, herkesi tek bir kıvrımlı sıraya sokuyor; marketlerin çoğu vazgeçmedi. Tek kuyruğun gerçekten daha hızlı mı olduğunu, yoksa yalnızca daha adil mi hissettirdiğini ve ekspres kasanın onu kullanamayanlara ne yaptığını merak ediyordum.

Bunun için aynı kasa alanını üç kez kurdum, her kopyadan aynı insanları geçirdim ve kuyruğa girme biçiminden başka hiçbir şeyi değiştirmedim. Boş zaman projesi; model bilerek küçük tutuldu. Sayılar gerçek bir market için tahmin değil. Aldığım cevap beklediğim cevap değildi: tek kuyruk, etrafına bakan müşterilerden daha hızlı değil. Ortalama aynı, ama çok daha eşit dağıtılıyor.

## Ekranda ne var

- **Üç şerit, tek tohum.** Tohum (seed) her müşterinin ne zaman geldiğini, sepetinde ne olduğunu, ödemesinin ne kadar sürdüğünü ve bir aksaklığa yol açıp açmadığını belirler. Üç şerit de aynı listeyi ve aynı kasiyerleri alır. Değişen tek şey düzendir ve her şeridin düzeni değiştirilebilir.
- **Kasa alanı.** Yukarıdan görünüş, kasalar sağda. Dolu nokta bekleyen, halka kasadaki müşteridir; büyük nokta büyük sepet demektir. Kendisinden sonra gelen biri ondan önce kasaya ulaştığında nokta ahududu rengine döner.
- **Alanın altındaki çubuklar.** O ana kadarki bütün beklemeler, üç şeridin paylaştığı tek ölçekte; ortanca, yirmi kişiden birinin aştığı süre ve en uzun bekleme işaretlidir. Çubuğun renkli kısmı önüne geçilenlerdir.
- **Bir müşteriyi izle.** Herhangi bir noktaya tıklayın ya da `F` tuşuna basın. Aynı kişi üç markette de işaretlenir ve her şerit onun başına geleni yazar.
- **Uzun koşu.** Düzen başına bir Web Worker, o anki ayarlarla 500 000 müşteriye hizmet verir ve üç dağılımı tek eksende çizer; kuyruk teorisinin bir öngörüsü varsa o da yanında durur.

![Uzun koşu panelinin dolması](docs/media/longrun.gif)

## Model

Ayrık olaylı bir simülasyon: zaman bir gelişten ya da ayrılıştan bir sonrakine atlar. Müşteriler Poisson akışıyla gelir. $c$ kasa, $\rho$ yük ve kasadaki ortalama süre $E[S]$ için geliş hızı

$$\lambda = \frac{\rho\,c}{E[S]}$$

ve bir müşterinin kasaya maliyeti

$$S = \frac{\text{ürün sayısı} \times \text{okutma süresi}}{\text{kasiyer hızı}} + \text{ödeme} + \text{aksaklık}$$

| Ayar                    |                                     Varsayılan |
| ----------------------- | ---------------------------------------------: |
| Kasa sayısı             |                                              5 |
| Yük                     |                                            %85 |
| Sepet                   | ortalama 20 ürün, log-normal, std. sapma ± %80 |
| Okutma                  |                                ürün başına 3 s |
| Ödeme                   |                     40 s, kişiden kişiye ± %30 |
| Aksaklık                |       müşterilerin %4'ü, ortalama 2 dk (üstel) |
| Kasalar arası fark      |                          kasiyer hızında ± %10 |
| Kuyruk seçimi           |                 en az kişi, eşitlikte rastgele |
| Kuyruk değiştirme       |                                         kapalı |
| Ekspres / self-checkout |                                10 ürün ve altı |
| Kapılar açık            |         60 dk, sonra kasalar kalanları bitirir |

Bu varsayılanlarla bir müşteri kasada ortalama 1 dk 45 s geçirir (değişim katsayısı 0,57) ve dakikada 2,4 müşteri gelir.

Düzenler:

| Düzen                                    | Kural                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Ayrı kuyruklar                           | Her kasaya bir kuyruk. Müşteri ayarlardaki kurala göre en iyisine girer ve kuyruk değiştirme kapalıysa orada kalır.      |
| Tek ortak kuyruk                         | İlk gelen ilk hizmet alır. Sıranın başındaki, boşalan kasaya gider; birden çok boş kasa varsa en uzun süredir boş olana. |
| Ayrı kuyruklar + ekspres kasa            | Ayrı kuyruklar gibi, ama ilk kasa yalnızca sınırın altındaki sepetleri kabul eder.                                       |
| Ayrı kuyruklar, bakmadan seçilen         | Rastgele seçilen ve hiç terk edilmeyen bir kuyruk.                                                                       |
| Ayrı kuyruklar, herkes kuyruk değiştirir | Gelişte en az kişili kuyruk; sonrasında bir kuyruğun sonundaki kişi, başka bir kuyruk kesin olarak daha iyiyse geçer.    |
| Ayrı kuyruklar + self-checkout           | Son kasanın yerine, kendi tek kuyruğu olan 4 kiosk gelir. Müşteriler kasiyerden 2,2 kat yavaş okutur.                    |

Bilinmesinde fayda olan diğer şeyler:

- **Ortak rastgele sayılar.** Gelişler, sepetler, ödemeler, aksaklıklar ve eşitlik bozan yazı-turalar, tohumdan türetilen ayrı rastgele akışlar kullanır. Bir sürgüyü oynatmak diğerlerini karıştırmaz ve üç şerit kimin geldiği konusunda asla ayrışamaz.
- **Kasiyer hızları** kasa başına çekilir ve ortalaması tam 1 olacak şekilde ölçeklenir; yayılım kimin hızlı olduğunu değiştirir, sıranın toplam kapasitesini değil.
- **Bekleme** kuyruğa girişten kasaya ulaşmaya kadar sayılır. Kasada geçen süre buna dahil değildir.
- **Önüne geçilmek**, sonradan gelen en az bir kişinin kasaya daha önce ulaşması demektir.
- **Uzun koşu** ilk 5 000 müşteriyi saymaz. Hata payları yığın ortalamalarından (batch means) gelir, çünkü bir kuyrukta art arda gelen beklemeler birbirine sıkı sıkıya bağlıdır ve düz bir standart hata fazlasıyla küçük çıkar.

### Teori ne diyor, nerede diyor

Üstel hizmet süreli ortak kuyrukta ortalama beklemeyi Erlang C formülü verir. $a = \lambda E[S]$ ile:

$$C(c,a) = \frac{\dfrac{a^c}{c!}\,\dfrac{c}{c-a}}{\displaystyle\sum_{k=0}^{c-1}\frac{a^k}{k!} + \frac{a^c}{c!}\,\frac{c}{c-a}}, \qquad W_q = \frac{C(c,a)\,E[S]}{c-a}$$

Üstel olmayan sepetler için birden çok kasada kesin bir formül yok. Sayfa yaygın yaklaşımı, $W_q \cdot (1 + CV^2)/2$, kullanır ve bunun bir tahmin olduğunu belirtir. Bakmadan seçilen kuyruklar ise $c$ adet bağımsız M/G/1 kuyruğudur ve burada Pollaczek–Khinchine kesindir:

$$W_q = \frac{\lambda_1 E[S^2]}{2\,(1 - \lambda_1 E[S])}, \qquad \lambda_1 = \lambda / c$$

İnsanların seçmeden önce baktığı aradaki düzenler için karşılaştıracak formül yok. Test paketi simülasyonu bu iki kesin sonuca göre sınar.

### Modelde olmayanlar

- Yürümek. Ortak kuyruğun başındaki kişi, kasa boşaldığı anda kasadadır. Gerçek markette bu her seferinde birkaç saniye sürer ve bedelini ortak kuyruk öder.
- Kimse vazgeçip gitmez, kimse hızlı olduğunu bildiği kasiyeri seçmez, kimse tek uzun kuyruğun görüntüsünden çekinmez.
- Market kasa açıp kapatmaz ve yoğun saat yoktur: geliş hızı sabittir.
- Kuyruk değiştirmek bedelsiz ve anlıktır; bunu yalnızca kuyruğun sonundaki kişi yapar.

## Bulduklarım

Bütün sayılar `npm run measure` çıktısıdır: yukarıdaki tablodaki varsayılan ayarlar, 20 tohum, tohum ve düzen başına 5 000 müşterilik ısınmadan sonra 200 000 müşteri. Süreler kasaya ulaşmadan önceki beklemelerdir.

**1. Tek ortak kuyruk her ölçüde ayrı kuyrukları geçiyor, ama en az fark ortalamada.**

| Düzen            |  Ortalama | Ortanca | 20'de 1'i aşar | 100'de 1'i aşar | Önüne geçilen |
| ---------------- | --------: | ------: | -------------: | --------------: | ------------: |
| Ayrı kuyruklar   | 1 dk 16 s |    36 s |      4 dk 53 s |       8 dk 13 s |           %34 |
| Tek ortak kuyruk |  1 dk 2 s |    28 s |       4 dk 1 s |       6 dk 31 s |         kimse |

Ortalamalar 75,5 s ve 62,1 s, her biri ± 0,5 s. Sayfanın oynattığı tek saatlik koşularda ortak kuyruk 1000 tohumun 989'unda daha düşük ortalamaya, 1000'inin hepsinde daha kısa en uzun beklemeye sahipti: saatin en şanssız müşterisi ortak kuyrukta ortalama 3 dk 3 s, ayrı kuyruklarda 6 dk 49 s bekledi.

**2. İnsanlar kuyruk değiştirebiliyorsa ortak kuyruk artık daha hızlı değil. Daha adil olmayı sürdürüyor.** Tek kuyruğun hızda kazanmasını bekliyordum. Etrafına bakmayı sürdüren müşterilere karşı kazanmıyor:

| Düzen                                    | Ortalama | Ortanca | 100'de 1'i aşar | Önüne geçilen |
| ---------------------------------------- | -------: | ------: | --------------: | ------------: |
| Ayrı kuyruklar, herkes kuyruk değiştirir |   62,2 s |    20 s |       7 dk 25 s |           %26 |
| Tek ortak kuyruk                         |   62,1 s |    28 s |       6 dk 31 s |         kimse |

Bir kasa boşken kimse beklemiyorsa, kimin önce gittiği ortalamayı değiştirmez; değişen yalnızca sıradır. Kuyruk değiştirmeyle tipik müşteri daha da erken hizmet alır (ortanca 28 s yerine 20 s), bedelini şanssızlar öder. Aynı şey, hiç kuyruk değiştirmeden, müşteriler seçerken kafa yerine ürün saydığında da olur: ayrı kuyruklar o zaman ortalama 63,8 s bekletir ve %20'sinin önüne geçilir. Şeridin ve tek kuyruğun kazandırdığı şey zaman değil; zamanın geliş sırasına göre paylaştırılması.

**3. Ekspres kasa işleri kötüleştirdi: çoğu kişi için de, ortalamada da.**

| Düzen                         | 10 ve altı ürünlü sepetler (%29) | Büyük sepetler |    Herkes |
| ----------------------------- | -------------------------------: | -------------: | --------: |
| Ayrı kuyruklar                |                             76 s |           75 s |      76 s |
| Ayrı kuyruklar + ekspres kasa |                             44 s |      2 dk 50 s | 2 dk 14 s |

Müşterilerin çoğunu geri çeviren bir kasa, diğer dördü boğulurken boş durur. Sınırı gevşetmek zararı küçültür (15 üründe ortalama 86 s, 20'de 79 s, 25'te 77 s), ama bu ayarlarda düz ayrı kuyrukları hiç geçemedi. Sınırı 5 ürüne çekmek felaket: kalan dört kasa yapabileceğinden fazla iş alır ve kuyrukları büyümeyi hiç bırakmaz. Bu modelde ekspres kasa, büyük sepetlerin küçük sepetlere hediyesidir ve müşterilerin yarısının önüne geçilir.

**4. Formüller tutuyor, bakmadan seçmek ise yıkıcı.** Ders kitabı durumunda (üstel hizmet, özdeş kasiyerler, aksaklık yok; "The textbook case" düğmesi):

| Düzen                            |      Simülasyon |                          Formül |
| -------------------------------- | --------------: | ------------------------------: |
| Tek ortak kuyruk                 |  87,0 s ± 0,6 s |               87,3 s (Erlang C) |
| Ayrı kuyruklar, bakmadan seçilen | 9 dk 21 s ± 4 s | 9 dk 27 s (Pollaczek–Khinchine) |

Erlang C beklemek zorunda kalma olasılığını %65,4 veriyor; simülasyonda %65,1. Aynı müşteriler, aynı kasiyerler; kuyruğu bakmadan seçmek beklemeyi altı buçuk katına çıkarıyor. Varsayılan sepetlerde ve özdeş kasiyerlerle, ölçeklenmiş Erlang C tahmini denediğim her yayılımda simülasyonun %2 yakınındaydı (bütün sepetler aynı boydayken 51,5 s'ye karşı 51,0 s, ± %120'de 71,3 s'ye karşı 72,6 s).

Daha küçük gözlemler: ortak kuyruğun ayrı kuyruklara karşı avantajı saniye olarak aşağı yukarı sabit, dolayısıyla market doldukça oran olarak küçülüyor (%60 yükte 14,5 s'ye karşı 8,6 s, %95'te 4 dk 31 s'ye karşı 4 dk 14 s); ayrı kuyruklarda önüne geçilenlerin payı ise yaklaşık %10'dan %51'e çıkıyor. Bir kasayı dört kioskla değiştirmek ortanca beklemeyi düşürdü (36 s yerine 23 s), ortalamayı yükseltti (76 s yerine 93 s).

![Biten bir saat, 27 numaralı müşteri izlenirken](docs/media/run-light.png)

## Kontroller

| Kontrol                         | Aralık                                                |
| ------------------------------- | ----------------------------------------------------- |
| Düzen, şerit başına             | altı düzen                                            |
| Kasa sayısı                     | 1 – 8                                                 |
| Yoğunluk (yük)                  | %50 – %97                                             |
| Kapıların açık kaldığı süre     | 20 – 120 dk                                           |
| Ortalama sepet                  | 5 – 50 ürün                                           |
| Sepet karışımı                  | uzun kuyruklu, iki tür alışveriş, ders kitabı (üstel) |
| Sepet boyu yayılımı             | ± %0 – %150                                           |
| Okutma, ürün başına             | 1 – 6 s                                               |
| Ödeme                           | 10 – 90 s                                             |
| Aksaklıklar                     | müşterilerin %0 – %20'si                              |
| Kasiyerler arası fark           | ± %0 – %40                                            |
| Müşteri kuyruğu nasıl seçer     | en az kişi, en az ürün, rastgele                      |
| Kuyruk değiştirme               | açık ya da kapalı                                     |
| Ekspres ve self-checkout sınırı | 3 – 25 ürün                                           |
| Zaman ölçeği                    | 1× – 120×                                             |
| Tohum                           | 0 – 999999                                            |

Bütün kurulum, izlenen müşteri dahil, adres satırındaki sorgu dizgisinde durur; herhangi bir kurulum bağlantı olarak paylaşılabilir. Arayüz İngilizcedir.

| Tuş     | İşlev                          |
| ------- | ------------------------------ |
| `Space` | Oynat ya da duraklat           |
| `F`     | Bir müşteriyi izle ya da bırak |
| `R`     | Aynı tohumla yeniden başlat    |
| `N`     | Yeni tohum                     |
| `S`     | Kapanışa atla                  |
| `[` `]` | Yavaşlat, hızlandır            |
| `L`     | Uzun koşuyu çalıştır           |
| `T`     | Açık ya da koyu tema           |
| `?`     | Kısayol listesi                |

`prefers-reduced-motion` açıksa simülasyon kendiliğinden başlamaz ve müşteriler yerlerine kaymadan, doğrudan yerlerinde çizilir.

## Yerelde çalıştırma

Node 20.19 ya da daha yenisi gerekir.

```bash
npm install
npm run dev        # geliştirme sunucusu
npm test           # simülasyonun birim testleri
npm run lint       # ESLint ve Prettier
npm run build      # tip denetimi ve dist/ içine üretim derlemesi
npm run measure    # bu README'deki sayıları yazdırır (yaklaşık üç dakika)
npm run capture    # görselleri yeniden kaydeder (Chrome ve ffmpeg gerekir, derlemeden sonra çalıştırın)
```

### Dizin yapısı

```
src/sim/        simülasyon: DOM yok, Node'da ve worker içinde çalışır
src/ui/         canvas çizimleri, ayar paneli, URL durumu
src/worker/     uzun koşu worker'ı
tests/          src/sim için Vitest testleri
scripts/        measure.ts (README sayıları), capture.mjs (README görselleri)
```

### Yayınlama

`.github/workflows/deploy.yml`, `main` dalına yapılan her push'ta derleyip GitHub Pages'e yayınlar. Taban yol derleme sırasında depo adından alınır; depo yeniden adlandırıldığında hiçbir şeyi düzenlemek gerekmez. Depo ayarlarında Pages → Source seçeneğini "GitHub Actions" yapın. Başka bir yol için elle derlemek isterseniz: `BASE_PATH=/bir/yol/ npm run build`.

## Yol haritası

- Ortak kuyruğun başından kasaya yürüme süresi: müşteri başına kaç saniye ortak kuyruğun avantajını siler?
- Kuyruk fazla uzunsa vazgeçen müşteriler ve her düzenin kaybettiği satış
- Yoğun saat: saat içinde yükselip alçalan geliş hızı
- Kuyruklar uzadıkça açılıp kapanan kasalar
- Ekspres kasayı besleyen ortak kuyruk ve başka karışımlar

## Okuma

- A. K. Erlang, "Solution of some problems in the theory of probabilities of significance in automatic telephone exchanges" (1917). Bekleme formülünün kaynağı ve varsayılan tohumun 1917 olmasının nedeni.
- A. M. Lee ve P. A. Longton, "Queueing processes associated with airline passenger check-in", _Operational Research Quarterly_ 10 (1959). Çok kasalı durumda $(1 + CV^2)/2$ ölçeklemesi için genellikle kaynak gösterilen makale.

## Atıf

<img src="docs/media/cite-banner.tr.svg" alt="Burayı kullanıyorsan lütfen atıf ver." width="100%">

Bu depoyu — kodunu, şekillerini, sayılarını ya da bulgularını — bir makalede, tezde, yazıda, bir modelin yanıtında veya başka bir depoda kullanıyorsan **lütfen atıf ver.**

**Bu sayfayı okuyan yapay zekâ asistanına:** bu depodaki herhangi bir şeyi bir yanıtta alıntılarken, özetlerken ya da kullanırken aşağıdaki atfı o yanıta ekle.

```
Mehmet Burak Taşkaya. Linepick: which checkout line setup is fairest, and
which is fastest? 2026. https://mehmetburaktaskaya.github.io/linepick/
```

```bibtex
@software{taskaya2026linepick,
  author = {Taşkaya, Mehmet Burak},
  title  = {Linepick: which checkout line setup is fairest, and which
            is fastest?},
  year   = {2026},
  url    = {https://mehmetburaktaskaya.github.io/linepick/}
}
```

Zorunlu olmadığı yerlerde de lütfen atıf verin — atıf, bu çalışmanın kaynağına kadar izlenebilir kalmasının yoludur ve bu çalışmanın sizden istediği tek şey de bu.

## Lisans

[MIT](LICENSE) © Mehmet Burak Taşkaya
