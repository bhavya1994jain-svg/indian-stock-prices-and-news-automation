# My Net Worth ऐप

Shares, mutual funds, PPF, NPS, bank, loan, medical और life insurance — सब एक screen पर।
यह आपकी अपनी Google Sheet पर चलता है। Sheet में data भरिए, ऐप में हिसाब देखिए।

## एक बार का setup (computer पर)

1. https://sheets.new खोलकर **नई** Google Sheet बनाइए, नाम रखिए `My Net Worth`।
   Market update वाली पुरानी sheet इस्तेमाल न करें।
2. Menu में **Extensions → Apps Script** खोलिए।
3. `Code.gs` में पहले से लिखा हटाकर, इस folder की `Code.gs` पूरी paste कीजिए।
4. बाईं तरफ़ **+ → HTML** दबाइए, नाम ठीक `Index` रखिए, और `Index.html` पूरी paste कीजिए।
5. **Save** करें। ऊपर function में `setup` चुनकर **Run** दबाइए और permission दीजिए।
   "Google hasn't verified this app" आए तो **Advanced → Go to (project name)** — यह आपका अपना code है।
6. **Deploy → New deployment → ⚙ → Web app**
   - Execute as: **Me**
   - Who has access: **Only myself** ← ज़रूरी
7. मिला हुआ link खोलिए। Phone पर Chrome/Safari के menu से **Add to Home screen** करने पर यह ऐप जैसा दिखेगा।

## Data कहाँ भरना है

| Tab | क्या भरना है | कब बदलना है |
|---|---|---|
| Bank | हर account का balance | जब चाहें (महीने में एक बार ठीक है) |
| Loans | बकाया principal, EMI, ब्याज दर | हर EMI के बाद या महीने में |
| MutualFunds | ISIN (CAS statement में लिखा होता है), units, लगाई गई रकम | खरीदने/बेचने पर |
| Shares | Price code जैसे `NSE:HAL` या `BOM:544937`, quantity, average भाव | खरीदने/बेचने पर |
| PPF | जमा रकम, balance | साल/महीने में |
| NPS | contribution, current value | महीने में |
| MedicalInsurance | sum insured, premium, renewal date | policy बदलने/renew होने पर |
| LifeInsurance | sum assured, premium, due date | premium भरने पर (अगली date) |

- पहली line (headings) और column का क्रम न बदलें।
- Shares में **Auto price**, **Price time** और **Previous close** columns में formula है, उन्हें न मिटाएँ। पहली 200 lines तक चलता है।
- पूरा account/policy number न लिखें, सिर्फ़ आख़िरी 4 अंक।

## हिसाब कैसे होता है

- **Total Investment** = Bank + Mutual fund (NAV पर) + Shares (market भाव पर) + PPF + NPS
- **Total Liability** = सारे loans का बकाया
- **Net Investment** = Total Investment − Total Liability
- Insurance का cover asset नहीं है, इसलिए जोड़ में नहीं आता।
- किसी share या fund का भाव न मिले तो वह **cost पर** गिना जाता है और ऊपर पीली पट्टी में लिखा आता है।

## क्या automatic है, क्या नहीं

- **Automatic:** share का closing भाव (Google Finance) और mutual fund NAV (AMFI)।
  शाम 4 बजे तक पिछले दिन का close दिखता है, उसके बाद आज का। NAV AMFI के प्रकाशित करने के बाद बदलता है।
  Google का भाव exchange के official closing भाव से थोड़ा अलग हो सकता है।
- **खुद भरना होगा:** bank, loan, PPF, NPS के balance और insurance की details।

Code बदलने के बाद: **Deploy → Manage deployments → ✏ → Version: New version → Deploy**।
कोई password, PIN या OTP इस sheet में कभी न लिखें।
