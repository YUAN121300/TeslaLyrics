# Evaluated inside an already authenticated TeslaMate release. Fixed RPC, no writes.
# Only numeric local IDs and the media allowlist may leave the process.
try do
  selection = __CAR_ID__
  cars = TeslaMate.Log.list_cars()
  result =
    if selection == 0 do
      %{status: "cars", cars: Enum.map(cars, fn car ->
        %{id: car.id, model: to_string(car.model || "")}
      end)}
    else
      with car when not is_nil(car) <- Enum.find(cars, &(&1.id == selection)),
           %{state: state, healthy: true} when state in [:online, :charging, :driving] <- TeslaMate.Vehicles.summary(car.id),
           %{access: access} when is_binary(access) <- TeslaMate.Auth.get_tokens(),
           region when region in [:chinese, :global] <- TeslaApi.Auth.region(struct(TeslaApi.Auth, token: access)) do
        base = if region == :chinese, do: "https://owner-api.vn.cloud.tesla.cn", else: "https://owner-api.teslamotors.com"
        client = Tesla.client([Tesla.Middleware.JSON, TeslaApi.Middleware.TokenAuth, TeslaApi.Middleware.FleetAuth],
          {Tesla.Adapter.Finch, [name: TeslaMate.HTTP, receive_timeout: 11500]})
        start = System.monotonic_time(:millisecond)
        reply = Tesla.get(client, "#{base}/api/1/vehicles/#{car.eid}/vehicle_data",
          query: [endpoints: "vehicle_state"], opts: [access_token: access])
        latency = System.monotonic_time(:millisecond) - start
        case reply do
          {:ok, %{status: 200, body: %{"response" => %{"vehicle_state" => vs}}}} ->
            m = vs["media_info"] || %{}
            source = (m["now_playing_source"] || "") |> to_string() |> String.trim() |> String.downcase()
            bluetooth = __ALLOW_BT__ and source in ["8", "bluetooth", "bluetooth audio", "bluetoothaudio", "bt", "btaudio", "a2dp"]
            artist = String.trim(m["now_playing_artist"] || "")
            allowed = source == "applemusic" or (bluetooth and artist != "")
            if vs["center_display_state"] == 0 or not allowed or String.trim(m["now_playing_title"] || "") == "" do
              %{status: "idle"}
            else
              %{status: "ready", title: m["now_playing_title"], artist: artist, bluetooth: bluetooth,
                album: m["now_playing_album"] || "", duration: m["now_playing_duration"],
                position: m["now_playing_elapsed"], playing: m["media_playback_status"] == "Playing",
                rtt: latency, stamp: vs["timestamp"]}
            end
          {:ok, %{status: 429}} -> %{status: "limited"}
          _ -> %{status: "unavailable"}
        end
      else
        _ -> %{status: "offline"}
      end
    end
  IO.puts(Jason.encode!(result))
rescue
  _ -> IO.puts(~s|{"status":"unavailable"}|)
catch
  _,_ -> IO.puts(~s|{"status":"unavailable"}|)
end
