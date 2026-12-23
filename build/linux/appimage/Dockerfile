FROM golang:1.27-trixie AS tools
RUN CGO_ENABLED=0 go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl dpkg-dev file binutils patchelf pkg-config desktop-file-utils librsvg2-dev \
    libgtk-4-dev libwebkitgtk-6.0-dev libgstreamer1.0-dev \
    gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav \
    gstreamer1.0-pipewire \
  && rm -rf /var/lib/apt/lists/*
COPY --from=tools /go/bin/wails3 /usr/local/bin/wails3
WORKDIR /app
