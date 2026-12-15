# Match Watchful warning schedules · December 15, 2026

Deploying this change leaves all camera settings untouched. Watchful is read-only.

- **Match Watchful** uses the linked site's regular weekly armed hours for intrusion and every supported warning. Watchful supplies one schedule. After verifying intrusion, COS sets the supported light and voice warning schedules to those same hours, enables their corresponding switches and reads the settings back. An unverified result requires review.
- **Verify now** rereads Watchful and the camera without changing either. COS can refresh its saved comparison.
- **Undo** restores the saved original times and switches only where the camera still has the settings written by that run.

## Camera evidence

Alibi publishes model sheets at `https://www.alibisecurity.com/media/docs/<lowercase-sku>-datasheet-as.pdf`. Keep each exact SKU, including its suffix. Hardware specifications identify expected features. COS must also verify the camera's actual scheduled actions and complete week plans.

| Exact models | Evidence and handling |
| --- | --- |
| ALI-PB50-LUAIS, ALI-PB80-LUAIS, ALI-PT80-LUAIS | Alibi lists red/blue strobes and audio messages for [bullets](https://alibisecurity.com/media/docs/NDAA-Product-List-2024-10-15.pdf#page=5) and [turrets](https://alibisecurity.com/media/docs/NDAA-Product-List-2024-10-15.pdf#page=3). |
| ALI-PB50-LUAIS-D, ALI-PB80-LUAIS-D, ALI-PT50-LUAIS-D, ALI-PT80-LUAIS-D | The [Alibi product guide](https://www.alibisecurity.com/media/docs/130-alibi-product-catalog.pdf#page=22) lists active deterrence, strobes and speakers. |
| [ALI-PB40-UAIS-D](https://www.alibisecurity.com/media/docs/ali-pb40-uais-d-datasheet-as.pdf) | White strobe and audible alarm. |
| [ALI-PB81-AI](https://www.alibisecurity.com/alibi-vigilant-performance-8mp-98-feet-ir-hd-ip-bullet-camera-with-led-strobe-and-audio-messaging-ali-pb81-ai), [ALI-PB81-AI-D](https://www.alibisecurity.com/alibi-vigilant-performance-8mp-98-feet-ir-hd-ip-bullet-camera-with-led-strobe-and-audio-messaging-ali-pb81-ai-d) | Alibi specifies an LED strobe and audio messaging. |
| [ALI-PZ40-UZAI-D](https://www.alibisecurity.com/media/docs/ali-pz40-uzai-d-datasheet-as.pdf) | Dual-lens PTZ with a speaker and infrared night vision. [Alibi's listing](https://www.alibisecurity.com/alibi-vigilant-4mp-ptz-security-camera-ali-pz40-uzai-d) marks active deterrence as unavailable. Require the camera to report a valid scheduled sound action (28). |
| [ALI-FB41-LUA-D](https://www.alibisecurity.com/alibi-vigilant-4mp-98-feet-dual-light-illuminite-ir-starlight-mini-bullet-ip-camera-ali-fb41-lua-d), [ALI-FB81-LUA-D](https://www.alibisecurity.com/alibi-vigilant-8mp-98-feet-dual-light-illuminite-ir-starlight-mini-bullet-ip-camera-ali-fb81-lua-d) | Both product pages list two-way audio and mark active deterrence as unavailable. |

For other models, require the camera's alarm capability flags together with corresponding scheduled actions and valid week plans. Infrared illumination, a microphone or talkback alone cannot establish warning support.

## Sound-only PTZ readback

The ALI-PZ40-UZAI-D may report a disabled light control (25) with no separate weekly light action (29). With a complete action list, verified sound week and no indication of an active or supported warning light, the card can confirm the supported schedules and explain that only sound has a warning week. Do not edit the idle light control. Keep a missing schedule under review when the camera advertises the light alarm or reports active, duplicate or ambiguous light controls. A verified light plan with positive capability still follows the site's hours.

This is a change to Match and Verify. Existing saved runs retain their original results. To revert, restore the previous Operations build and the four cos-match-watchful files from 40768bed67f710807eff74798353bf2ded4f885b.
