# Chart Witness

Chart Witness, editörlerin bir Solana fiyat iddiasını aynı zaman aralığında işlem gören havuzların kaynak verileriyle karşılaştırmasını sağlar. İlk sürüm, 15 Aralık 2026 Long Tail Analytics, Data & Media başvurusu için kayıtlı BONK/SOL örneğini açar.

Arayüz React ve TypeScript ile geliştirildi. Cloudflare Worker, kayıtlı GeckoTerminal örneğini ve CoinGecko üzerinden canlı Solana sorgularını sunar. Yerel çalışma için Cloudflare hesabı gerekmez.

## Yerel çalıştırma

Bağımlılıkları ilk kurulumda veya `package-lock.json` değiştiğinde yükleyin. Windows’ta `npm.cmd ci` komutundan önce geliştirme sunucusunu kendi terminalinde `Ctrl+C` ile durdurun. Çalışan sunucu `esbuild.exe` dosyasını açık tutabilir.

```powershell
npm.cmd ci
```

Bağımlılıklar kuruluysa sunucuyu şu komutla başlatın.

```powershell
npm.cmd run dev
```

[http://127.0.0.1:5173/](http://127.0.0.1:5173/) adresini açın. Üretim derlemesi için `npm.cmd run build` komutunu kullanın.

## Canlı sorguyu deneme

`POST /api/check` için `.dev.vars` dosyasında `COINGECKO_API_KEY` tanımlayın. Windows’ta proje klasöründeki PowerShell’den `notepad .dev.vars` komutuyla dosyayı açabilirsiniz. Hackathon Analyst anahtarı için varsayılan Pro bağlantısı kullanılır. Demo anahtarıyla `COINGECKO_API_PLAN=demo` ekleyin. Kayıtlı BONK örneği anahtar gerektirmez.

Tarayıcıda **Check another token** bölümünde JUP örneği hazır gelir. **Check claim** düğmesine basın. Kendi sorgunuz için bir Solana mint adresi, UTC’de tamamlanmış bir 15 dakikalık aralığın başlangıcı ve pozitif bir yüzde girin.

Aynı JUP örneğini PowerShell’den de çalıştırabilirsiniz. Aralık 9 Aralık 2026 saat 20.45–21.00 UTC.

```powershell
$body = @{
    mint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
    startUtc = '2026-12-09T20:45:00Z'
    thresholdPercent = 0.5
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:5173/api/check' -ContentType 'application/json' -Body $body
```

Uç nokta, CoinGecko’nun sorgu anındaki havuz sıralamasından ilk üç farklı havuzu inceler. Yüzdelerin karşılaştırması kaynak fiyatları üzerinden yapılır ve sonuç yalnızca kıyaslanabilir havuzları sayar. Tarayıcıda yalnızca eşik değiştiğinde aynı fiyat kayıtlarıyla yeniden hesaplama yapılır. Worker, tamamlanmış sorgu verisini beş dakika önbellekte tutar.

Yerel testleri `npm.cmd test` komutuyla çalıştırın. Testler Node.js 22.18 veya üzeriyle çalışır ve CoinGecko anahtarı gerektirmez.
