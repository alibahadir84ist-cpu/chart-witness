# Chart Witness demo

Two-minute walkthrough for the Long Tail Analytics, Data & Media track.

## Demo setup

- [Chart Witness](https://chart-witness.chart-witness-lab.workers.dev/) and [Event Replay](https://chart-witness.chart-witness-lab.workers.dev/event-replay)
- Event name `Jupiter Q3 Active Staking Rewards announcement`
- Event reference [Jupiter’s original post](https://x.com/JupiterExchange/status/2109932940771700746)
- Solana mint `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`
- Event time **October 13, 2026, 09:03 UTC**. The original post displays **12:03 in Türkiye (UTC+3)**.
- Request **5 pools**. The captured replay selected **Orca · C1MgL…W8Wz** with trades in all four intervals on both sides.

## Read-along script

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00–0:35 | Start on the live home page. Click **See the BONK evidence**. Leave **Minimum move** at **1.5%**. Point to the one-of-three result and **What this means**. | “Did BONK rise one and a half percent across markets? Here is how I would check before putting that claim into a story. Chart Witness checks three Solana liquidity pools over the same fifteen minutes. One pool reached one and a half percent above its opening price. That pool accounted for about ninety-six percent of the trading volume across the three. I can report both how widely the move appeared and where the trading was concentrated.” |
| 0:35–0:50 | Change **Minimum move** to **0.5%**. Point to the updated result and volume interpretation. | “Now I lower the threshold to half a percent. Two of the three pools qualify. The evidence is the same, and the number and interpretation update together.” |
| 0:50–1:35 | Click **Investigate an event**. Show the original Jupiter post and its timestamp. Back in Event Replay, enter the JUP mint, **09:03 UTC**, the event name and source, and **5 pools**. Click **Run event replay**. Point to Orca, the event marker and the before and after cards. | “Next, I open Event Replay for Jupiter’s announcement that Q3 staking rewards claims were live. The post appeared at nine oh three UTC. I add the original link, enter Jupiter’s Solana mint, and request five pools. The selected Orca pool had trades in every interval on both sides. It closed one point zero four percent lower in the hour before, and zero point four five percent lower in the hour after. Trading volume was higher in the later window. For an editor, that means the later hour was busier and still closed below its own opening price.” |
| 1:35–2:00 | Open **View 15-minute data and sources**. Point to the excluded interval and the source links. Select **Copy finding** and show **Copied**. | “The table lets me inspect each fifteen-minute close and its traded volume. The marked interval contains the announcement and stays out of both totals. I can open the source links or copy the finding with the pool, the UTC windows and the coverage, ready to check and quote.” |

## Record or upload

- To record your own narration in OBS Studio, add the browser as a **Window Capture** source, check the microphone level in **Audio Mixer**, and choose **Start Recording**. Follow the script, stop at two minutes, and play back the clip. [OBS Quick Start Guide](https://obsproject.com/kb/quick-start-guide)
- In YouTube Studio, select **Create → Upload videos**, upload the MP4, and choose **Unlisted** under **Visibility**. Save and open the resulting link in a signed-out window before adding it to Superteam. [YouTube upload guide](https://support.google.com/youtube/answer/57407) · [YouTube visibility settings](https://support.google.com/youtube/answer/157177)
