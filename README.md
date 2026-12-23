# Perimeter

Live Tapo cameras on a rooted LG webOS TV. Everything runs on the TV. No computer or server is needed.

- A grid of 1 to 8 cameras, and a fullscreen view of one camera.
- Add, edit and delete cameras with the TV remote, or type the details on your phone.
- Cameras reconnect by themselves, and stay saved after a restart.

There is no audio, no recording and no motion alert.

## Requirements

- An LG TV with a 64-bit (aarch64) processor, rooted, with [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel). In the Homebrew Channel settings, the root status must be OK.
- Tapo cameras with RTSP, on the same network as the TV.
- A Camera Account for each camera (see below).

Tested on an LG G5 with webOS 10.3.1, and Tapo C510W and C320WS cameras.

## Install

1. Get the `.ipk` file from the releases page, or [build it](#build).
2. Install it with [Dev Manager](https://github.com/webosbrew/dev-manager-desktop).
3. Open **Perimeter** on the TV.

## Add a camera

First, create the Camera Account. It is not your TP-Link login.

1. In the Tapo app, open the camera, then its settings.
2. Open **Advanced settings**, then **Camera account**.
3. Choose a user and a password.
4. In the settings, open **Device info** and note the IP address.

Then, on the TV:

1. Select **Add a camera**.
2. Enter the IP address, user, password and name.
3. Check the preview, then select **Save camera**.

In your router, reserve a fixed IP address for each camera. If the address changes, the app cannot find the camera.

To type faster, select **Use my phone** on the address, user or password screen, and scan the code. The LG ThinQ app's keyboard also works.

## Use

| Where | Button | Action |
|---|---|---|
| Grid | Arrows, OK | Choose a camera, open it fullscreen |
| Grid | Up, from the top row | Open the menu: add a camera, settings |
| Fullscreen | Left, Right | Previous or next camera |
| Fullscreen | OK | Show the controls |
| Anywhere | Back | One level up |

The Magic Remote pointer works everywhere.

To edit or delete a camera, open **Settings** and select the camera.

## Troubleshooting

| Message | What to do |
|---|---|
| Wrong user or password | Use the Camera Account, not the TP-Link login. The app does not try again until you change the details or select **Try again**. |
| No camera at this address | Check the camera's power and Wi-Fi. Check its IP address in the Tapo app. |
| This camera does not share its video | Create the Camera Account. Some battery cameras have no RTSP. |
| Perimeter cannot start its video service | In Homebrew Channel, check that the root status is OK. Restart the TV. |
| The phone does not open the page | Connect the phone to the same Wi-Fi as the TV. Guest networks often block this. |

Each camera allows only a few viewers at the same time. If a camera drops out, close other apps that show it.

## Uninstall

1. In Perimeter, delete each camera. This removes the passwords from the TV.
2. Uninstall the app from the TV's app list.
3. Optional: remove the empty data folder with `rm -r /var/lib/perimeter` over SSH.

## Security

- **Passwords** are in `/var/lib/perimeter/cameras.json` on the TV. Only root and the app's own user can read this file. It is not encrypted, because the key would have to be on the same TV.
- **Root** is used only to start the helper. The helper, go2rtc and ffmpeg run as a separate user without root rights.
- **Network:** go2rtc has no open port. The helper listens only on the TV itself (`127.0.0.1`), and answers only with a random key that changes at each start. Other web pages on the TV cannot use it.
- **Phone page:** the TV opens one port on your network while the QR code is on screen, for at most 10 minutes. The page encrypts the details with a key from the QR code, so a listener on the Wi-Fi cannot read them. An attacker who can change your network traffic could replace the page. If you do not trust your network, type on the TV.
- Camera video travels unencrypted on your network. This is how RTSP works.

## How it works

```
Tapo camera --RTSP--> go2rtc --> helper --> app
                        |
                      ffmpeg (grid pictures only)
```

The TV can play only one video at a time, so the grid shows JPEG pictures from the camera's low quality stream. Fullscreen plays the high quality stream with the TV's video decoder.

## Build

Needs Docker, Node 20 or later, and curl.

```sh
npm run build      # makes dist/com.cmiguel.perimeter_1.0.0_all.ipk
```

Tests also need ffmpeg and Google Chrome:

```sh
npm install
npm run test:setup
npm test
```

## License

MIT, see [LICENSE](LICENSE). The app includes [go2rtc](https://github.com/AlexxIT/go2rtc) (MIT), [FFmpeg](https://ffmpeg.org) (LGPL 2.1 or later), [TweetNaCl.js](https://github.com/dchest/tweetnacl-js) (Unlicense), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) and [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) (OFL 1.1). Their licenses are in `app/licenses`.

FFmpeg is built with [this file](scripts/ffmpeg.Dockerfile), without GPL parts. Each release includes its exact source code.

Perimeter is not connected to TP-Link or LG. Tapo is a trademark of TP-Link.
