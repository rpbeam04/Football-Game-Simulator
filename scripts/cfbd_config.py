"""CFBD client configuration. The API key is read from the `cfbd_key` environment variable."""
import os

import cfbd


def configuration() -> cfbd.Configuration:
    key = os.environ.get("cfbd_key")
    if not key:
        raise SystemExit("Set the cfbd_key environment variable to your CFBD API key.")
    config = cfbd.Configuration(access_token=key)
    # the client does not read the usual proxy variables itself
    config.proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    config.ssl_ca_cert = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
    return config
