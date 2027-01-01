# frozen_string_literal: true

# Streams a Marquetry spec to the browser: POST /api/ui with { prompt, spec? }.
#
# Add to config/routes.rb:
#   post "/api/ui", to: "ui#create"
#
# Add your own authentication and a rate limit before you put this endpoint on the internet.
class UiController < ApplicationController
  include ActionController::Live

  # The catalog prompt. Make this file again when the catalog changes:
  #   node script/export-prompt.mjs
  SYSTEM_PROMPT = Rails.root.join("config/marquetry_prompt.txt").read.freeze

  def create
    started = false
    ui_stream.call(prompt: params[:prompt], spec: params[:spec]&.to_unsafe_h) do |text|
      write_headers unless started
      started = true
      response.stream.write(text)
    end
  rescue ArgumentError => e
    render json: { error: e.message }, status: :bad_request
  rescue Marquetry::UiStream::Refused => e
    render json: { error: e.message }, status: :unprocessable_entity
  rescue ActionController::Live::ClientDisconnected
    # The browser closed the connection. UiStream already stopped the model request.
    nil
  rescue StandardError => e
    report_failure(e, started)
  ensure
    response.stream.close
  end

  private

  def write_headers
    response.headers["Content-Type"] = "application/jsonl; charset=utf-8"
    response.headers["Cache-Control"] = "no-store"
    # Proxies must not hold the stream.
    response.headers["X-Accel-Buffering"] = "no"
  end

  def report_failure(error, started)
    # The error stays in the server log. The client gets no detail from the API.
    Rails.logger.error("The model request failed: #{error.class}: #{error.message}")
    # After the first patch the status is already sent, so the stream only ends.
    render json: { error: "The model request failed" }, status: :bad_gateway unless started
  end

  def ui_stream
    # The client reads ANTHROPIC_API_KEY.
    Marquetry::UiStream.new(client: Anthropic::Client.new, system_prompt: SYSTEM_PROMPT)
  end
end
