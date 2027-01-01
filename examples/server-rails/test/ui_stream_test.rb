# frozen_string_literal: true

require "minitest/autorun"
require "json"
require_relative "../lib/marquetry/ui_stream"

# A client that plays a script, so no test calls the API.
class FakeClient
  Message = Struct.new(:stop_reason)

  class Stream
    attr_reader :closed

    def initialize(chunks, stop_reason, error)
      @chunks = chunks
      @stop_reason = stop_reason
      @error = error
      @closed = false
    end

    def text
      Enumerator.new do |out|
        @chunks.each { |chunk| out << chunk }
        raise @error if @error
      end
    end

    def accumulated_message = Message.new(@stop_reason)

    def close
      @closed = true
    end
  end

  attr_reader :calls

  def initialize(chunks: [], stop_reason: :end_turn, error: nil)
    @calls = []
    @stream = Stream.new(chunks, stop_reason, error)
  end

  def messages = self

  def stream(**params)
    @calls << params
    @stream
  end
end

class UiStreamTest < Minitest::Test
  PROMPT = "You build a user interface."

  def ui(client, **)
    Marquetry::UiStream.new(client: client, system_prompt: PROMPT, **)
  end

  def test_gives_each_text_chunk_to_the_block
    client = FakeClient.new(chunks: ['{"op":"add",', %("path":"/root","value":"a"}\n)])
    out = []
    ui(client).call(prompt: "A greeting") { |text| out << text }
    assert_equal %({"op":"add","path":"/root","value":"a"}\n), out.join
  end

  def test_sends_a_cached_system_prompt_and_the_prompt_of_the_user
    client = FakeClient.new(chunks: ["x"])
    ui(client).call(prompt: "A greeting") { nil }
    call = client.calls.first
    assert_equal :"claude-opus-5-5", call[:model]
    assert_equal [{ type: "text", text: PROMPT, cache_control: { type: "ephemeral" } }], call[:system_]
    assert_equal [{ role: "user", content: "A greeting" }], call[:messages]
    assert_equal({ effort: "medium" }, call[:output_config])
    assert_equal 64_000, call[:max_tokens]
  end

  def test_uses_the_model_and_the_effort_of_the_caller
    client = FakeClient.new(chunks: ["x"])
    ui(client, model: "claude-haiku-5-5", effort: "low").call(prompt: "x") { nil }
    assert_equal :"claude-haiku-5-5", client.calls.first[:model]
    assert_equal({ effort: "low" }, client.calls.first[:output_config])
  end

  def test_gives_the_current_spec_to_the_model
    client = FakeClient.new(chunks: ["x"])
    spec = { "root" => "a", "elements" => {}, "state" => {} }
    ui(client).call(prompt: "Make it louder", spec: spec) { nil }
    content = client.calls.first[:messages].first[:content]
    assert_includes content, "Make it louder"
    assert_includes content, JSON.generate(spec)
  end

  def test_refuses_an_empty_prompt_before_it_calls_the_model
    client = FakeClient.new
    assert_raises(ArgumentError) { ui(client).call(prompt: "  ") { nil } }
    assert_raises(ArgumentError) { ui(client).call(prompt: nil) { nil } }
    assert_empty client.calls
  end

  def test_raises_refused_when_the_model_refuses
    client = FakeClient.new(stop_reason: :refusal)
    assert_raises(Marquetry::UiStream::Refused) { ui(client).call(prompt: "x") { nil } }
  end

  def test_raises_empty_when_the_model_gives_no_text
    client = FakeClient.new
    assert_raises(Marquetry::UiStream::Empty) { ui(client).call(prompt: "x") { nil } }
  end

  def test_closes_the_stream_when_the_block_raises
    client = FakeClient.new(chunks: %w[a b])
    assert_raises(IOError) do
      ui(client).call(prompt: "x") { |_| raise IOError, "client went away" }
    end
    assert client.stream.closed
  end

  def test_closes_the_stream_and_raises_again_when_the_model_call_fails
    client = FakeClient.new(chunks: ["a"], error: RuntimeError.new("dropped"))
    out = []
    assert_raises(RuntimeError) { ui(client).call(prompt: "x") { |text| out << text } }
    assert_equal ["a"], out
    assert client.stream.closed
  end

  def test_needs_a_block
    assert_raises(ArgumentError) { ui(FakeClient.new).call(prompt: "x") }
  end
end
