"""The web app with the network off, for tests/test_web_sweep.py (SPEC.md D52): the AI is in LIVE mode with a dummy key,
and every connection that leaves this computer is refused and written to a log. So a click that would call the AI shows
up in the log instead of being hidden by offline mode.

    python tests/no_network_server.py PORT LOGFILE
"""
import socket
import sys

LOCAL = {"127.0.0.1", "::1", "localhost", "0.0.0.0", None, ""}
port, log = int(sys.argv[1]), sys.argv[2]
_connect, _connect_ex, _lookup = socket.socket.connect, socket.socket.connect_ex, socket.getaddrinfo


def _refuse(host):
    with open(log, "a", encoding="utf-8") as fh:
        fh.write(f"{host}\n")
    raise OSError(f"network off: {host}")


def _host(address):
    return address[0] if isinstance(address, tuple) else None


def connect(self, address):
    return _connect(self, address) if _host(address) in LOCAL else _refuse(_host(address))


def connect_ex(self, address):
    return _connect_ex(self, address) if _host(address) in LOCAL else _refuse(_host(address))


def getaddrinfo(host, *a, **k):
    return _lookup(host, *a, **k) if host in LOCAL else _refuse(host)


socket.socket.connect, socket.socket.connect_ex, socket.getaddrinfo = connect, connect_ex, getaddrinfo

if __name__ == "__main__":
    import uvicorn
    sys.path.insert(0, ".")
    uvicorn.run("api.serve:app", host="127.0.0.1", port=port)
