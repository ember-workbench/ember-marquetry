# frozen_string_literal: true

require "json"

module Marquetry
  # Asks Claude for a Marquetry spec, and gives the JSONL patches to a block as they arrive.
  # This class has no dependency on Rails. The controller writes each chunk to the response.
  class UiStream
    # The model refused the request.
    class Refused < StandardError; end

    # The model gave no text.
    class Empty < StandardError; end

    DEFAULT_MODEL = "claude-opus-5-5"
    MAX_TOKENS = 64_000

    # client:: an Anthropic::Client.
    # system_prompt:: the text from `catalog.prompt()`. See script/export-prompt.mjs.
    def initialize(client:, system_prompt:, model: DEFAULT_MODEL, effort: "medium")
      @client = client
      # The system prompt is the same bytes for each request, so the API can cache it.
      @system = [{ type: "text", text: system_prompt, cache_control: { type: "ephemeral" } }]
      @model = model.to_sym
      @effort = effort
    end

    # Yields each chunk of text from the model. Raises Refused or Empty when no patch arrives.
    # An error from the block, for example a client that went away, stops the model request.
    def call(prompt:, spec: nil)
      raise ArgumentError, "UiStream#call needs a block" unless block_given?
      raise ArgumentError, "The request needs a prompt" if prompt.to_s.strip.empty?

      stream = open_stream(content_for(prompt, spec))
      started = false
      begin
        stream.text.each do |text|
          started = true
          yield text
        end
      rescue StandardError
        stream.close
        raise
      end
      return if started

      raise Refused, "The model refused the request" if stream.accumulated_message.stop_reason == :refusal

      raise Empty, "The model gave no text"
    end

    private

    def open_stream(content)
      @client.messages.stream(
        model: @model,
        max_tokens: MAX_TOKENS,
        output_config: { effort: @effort },
        system_: @system,
        messages: [{ role: "user", content: content }]
      )
    end

    def content_for(prompt, spec)
      return prompt unless spec

      "#{prompt}\n\nThe current spec follows. Write only the patches that change it.\n#{JSON.generate(spec)}"
    end
  end
end
