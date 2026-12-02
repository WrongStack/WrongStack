# Native Kiro provider

- API key: run `wstack auth kiro`, or set `KIRO_API_KEY` before starting WrongStack.
- AWS Builder ID: run `wstack auth login kiro` and approve the device code.
- IAM Identity Center: set `KIRO_START_URL` and, if known, `KIRO_SSO_REGION`, then run `wstack auth login kiro-idc`.

HQ can renew either device-code login. Devices receive the current access token and profile routing metadata, not the refresh token or SSO client secret. WrongStack never substitutes another account’s CLI or IDE session if renewal fails. Social, cached-session, and external-IdP login are not supported.

This implementation adapts Ilker Ulusoy’s contribution in [WrongStack #463](https://github.com/WrongStack/WrongStack/pull/463), which was based on [pi-provider-kiro](https://github.com/mikeyobrien/pi-provider-kiro). The upstream package declares the MIT license. See [the third-party notice](./THIRD_PARTY_LICENSE.md).
