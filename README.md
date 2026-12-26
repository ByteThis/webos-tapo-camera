<p align="center">
  <img src="docs/images/icon.png" width="96" alt="Perimeter icon">
</p>

<h1 align="center">Perimeter</h1>

<p align="center">
  Watch your Tapo cameras live on a rooted LG webOS TV.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/LG-webOS-000000?style=flat-square&logo=lg&logoColor=white" alt="LG webOS">
  <img src="https://img.shields.io/badge/arch-aarch64-555555?style=flat-square" alt="Architecture: aarch64">
</p>

![Six cameras on one screen](docs/images/grid.jpg)

Perimeter is a free, open source app for LG TVs. It shows the live video of your TP-Link Tapo cameras, up to 10 at the same time. Select a camera to see it fullscreen. Add cameras from your own network, or from anywhere with your Tapo account. You need a rooted TV, because LG's store does not offer the app.

Perimeter runs entirely on the TV. You do not need a computer, a server or a hub.

## Features

- **Up to 10 cameras on one screen.** Choose the layout, for example 1 big and 4 small.
- **Your order.** Move the most important cameras to the big tiles.
- **HD in the grid.** With up to 4 cameras on screen, every tile is HD. With more, the first 1 to 3 tiles are HD.
- **Fullscreen view** in the camera's full quality, decoded by the TV's hardware.
- **Cameras at home** connect directly over your network, without the cloud.
- **Cameras anywhere** connect through your Tapo account.
- **Made for the remote.** Arrows, OK and Back do everything. The Magic Remote pointer also works.
- **Type on your phone.** Scan a QR code instead of typing passwords with the remote.
- **Reconnects by itself** when a camera or the network comes back.

Perimeter has no audio, recording or motion alerts.

## Screenshots

| Fullscreen | Add a camera |
|---|---|
| ![Fullscreen view with controls](docs/images/fullscreen.jpg) | ![Choose where the camera is](docs/images/add-camera.jpg) |
| **Cameras of a Tapo account** | **Settings** |
| ![List of cameras](docs/images/choose-camera.jpg) | ![Settings](docs/images/settings.jpg) |
| **Choose a layout** | **Change the order** |
| ![Three layouts for 6 cameras](docs/images/layout.jpg) | ![A camera moves to another place](docs/images/order.jpg) |

## Requirements

- A **rooted** LG TV with webOS 10.0 or later and a 64-bit (aarch64) processor.
- [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel), with the root status OK in its settings.
- One of these for each camera:
  - **At home:** a camera with RTSP, and its Camera Account.
  - **Anywhere:** a Tapo account and an internet connection.

Tested on an LG G5, and on Tapo C510W and C320WS cameras. Other models can work, but are not tested.

## Installation

1. Download the `.ipk` file from the [latest release](https://github.com/ByteThis/webos-tapo-camera/releases/latest).
2. Install it with [Dev Manager](https://github.com/webosbrew/dev-manager-desktop).
3. Open **Perimeter** on the TV.

You can also [build it from source](#build-from-source).

## Add a camera

### At home

First, create a Camera Account. It is not your TP-Link login.

1. In the Tapo app, open the camera, then its settings.
2. Select **Advanced settings**, then **Camera account**.
3. Choose a user name and a password.
4. In the camera's settings, open **Device info** and note the IP address.

Then, on the TV:

1. Select **Add a camera**, then **In this home**.
2. Enter the IP address, user, password and name, or select **Use my phone**.
3. Check the preview, then select **Save camera**.

> [!TIP]
> Reserve a fixed IP address for each camera in your router. If the address changes, edit the camera in **Settings**.

### Anywhere, with a Tapo account

> [!WARNING]
> This way is not official. It uses the same cloud as the Tapo app, but TP-Link does not support it. It can stop working at any time, and TP-Link could suspend an account that uses it.

1. Select **Add a camera**, then **Anywhere, with my Tapo account**.
2. Enter the email and password of the Tapo app, or select **Use my phone**.
3. If TP-Link sends a code by email, enter it.
4. Choose a camera, check the preview, then select **Save camera**.

To sign out, open the same camera list and select **Sign out**.

## Controls

| Where | Button | Action |
|---|---|---|
| Grid | Arrows, OK | Choose a camera, open it fullscreen |
| Grid | Up, from the top row | Open the menu: add a camera, settings |
| Fullscreen | Left, Right | Previous or next camera |
| Fullscreen | OK | Show the controls |
| Anywhere | Back | One level up |

In **Settings** you can also:

- **Change the layout:** select **Screens and layout**. Choose the number of cameras on screen, then a layout below it.
- **Change the order:** select **Change order**. Press OK on a camera, move it with Up and Down, then press OK again. Back cancels.
- **Edit or delete a camera:** select the camera.

## Troubleshooting

| Message | What to do |
|---|---|
| Wrong user or password | Use the Camera Account, not the TP-Link login. The app does not try again until you change the details or select **Try again**. |
| No camera at this address | Check the camera's power, Wi-Fi and IP address. |
| This camera does not share its video | Create the Camera Account. Some battery cameras have no RTSP. |
| No connection to the Tapo cloud | Check the TV's internet connection. If it works, try again later. |
| No video from a camera | Check that the camera is online in the Tapo app. |
| Signed out of Tapo | Select the camera and sign in again. |
| Perimeter cannot start its video service | In Homebrew Channel, check that the root status is OK. Restart the TV. |
| The phone does not open the page | Connect the phone to the same Wi-Fi as the TV. Guest networks often block this. |

Each camera allows only a few viewers at the same time. If a camera drops out, close other apps that show it.

## Security

- **Passwords.** Camera passwords are saved in `/var/lib/perimeter/cameras.json`. Only root and the app's own user can read this file. It is not encrypted, because the key would have to be on the same TV.
- **Tapo account.** The password goes only to TP-Link and is not saved. The TV keeps the email and access keys, which open all cameras of the account. Signing out removes them. If you lose the TV, change your Tapo password.
- **Root.** Root is used only to start the helper. The helper, go2rtc and ffmpeg run as a separate user without root rights.
- **Network.** go2rtc has no open port. The helper listens only on the TV itself, and answers only with a random key that changes at each start.
- **Phone page.** The TV opens one port while the QR code is on screen, for at most 10 minutes. The page encrypts the details with a key from the QR code. An attacker who can change your network traffic could replace the page, so on a network that you do not trust, type on the TV.
- **Video.** Video from cameras at home is not encrypted on your network, because of how RTSP works. Video from the Tapo cloud is encrypted on its way to the TV.
- **Fault log.** `/var/lib/perimeter/cloud.log` has result numbers and device models, without logins, keys or camera names.

## How it works

```mermaid
flowchart LR
  H[Camera at home] -- RTSP --> S[Helper and go2rtc]
  C[Tapo cloud] -- TLS --> S
  S -- original video --> V[Fullscreen and first tile]
  S --> F[ffmpeg] -- JPEG pictures --> G[Other tiles]
```

LG lets an app play only one video at a time. Perimeter uses it for fullscreen, and for the first tile of the grid. ffmpeg turns the video of the other tiles into JPEG pictures on the TV's processor.

The processor cannot do this in HD for 10 cameras. The number of HD tiles therefore depends on the number of cameras on screen:

| Cameras on screen | HD tiles |
|---|---|
| 1 to 4 | All |
| 5 to 7 | 3 |
| 8 | 2 |
| 9 or 10 | 1, or 2 in the layout with 2 big tiles |

The other tiles use the camera's low quality stream (640x360). On an LG G5, 5 cameras show about 15 pictures per second, and 10 cameras show 7 to 9.

## Build from source

You need Docker, Node 20 or later, and curl.

```sh
npm run build      # makes dist/com.cmiguel.perimeter_1.0.0_all.ipk
```

The tests also need ffmpeg and Google Chrome:

```sh
npm install
npm run test:setup
npm test
```

## Uninstall

1. In Perimeter, sign out of Tapo and delete each camera. This removes the passwords and keys from the TV.
2. Uninstall the app from the TV's app list.
3. Optional: remove the data folder with `rm -r /var/lib/perimeter` over SSH.

## License and credits

Perimeter is available under the [MIT License](LICENSE). It includes:

- [go2rtc](https://github.com/AlexxIT/go2rtc) (MIT)
- [FFmpeg](https://ffmpeg.org) (LGPL 2.1 or later), built with [this file](scripts/ffmpeg.Dockerfile), without GPL parts. Each release includes its exact source code.
- Parts of the protocol of [OnTapo](https://github.com/noriellecruz/ontapo) (MIT)
- [TweetNaCl.js](https://github.com/dchest/tweetnacl-js) (Unlicense)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT)
- [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) (OFL 1.1)

Their licenses are in `app/licenses`. The camera pictures in the screenshots are drawings.

Perimeter is an independent project. It is not affiliated with TP-Link or LG. Tapo is a trademark of TP-Link.
