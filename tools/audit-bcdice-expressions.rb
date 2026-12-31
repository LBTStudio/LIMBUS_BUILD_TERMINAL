#!/usr/bin/env ruby
# frozen_string_literal: true

require "json"
require "bcdice"

payload = JSON.parse(STDIN.read)
errors = []
round_values = [0, 1, -1, 99, -99]

payload.fetch("records").each do |record|
  kind = record.fetch("kind")
  expression = record.fetch("expression")
  contexts = record.fetch("contexts", [])
  label = contexts.first || "(unknown source)"

  round_values.each_with_index do |value, index|
    # CCFOLIA expands {status} placeholders before BCDice parses the resulting command.
    # Test both positive and negative substitutions because they exercise unary +/- positions.
    resolved = expression.gsub(/\{[^{}]+\}/, value.to_s)

    parsed =
      case kind
      when "arithmetic"
        BCDice::Arithmetic::Parser.parse(resolved)
      when "add-dice"
        BCDice::CommonCommand::AddDice::Parser.parse(resolved)
      else
        errors << "Unknown expression kind: #{kind} (#{label})"
        next
      end

    unless parsed
      errors << "#{kind} parse failed [#{label}] value=#{value}: #{resolved}"
      break
    end
  end
end

unless errors.empty?
  warn "BCDice #{BCDice::VERSION} rejected #{errors.length} generated expression(s):"
  errors.first(100).each { |error| warn "  - #{error}" }
  warn "  ... #{errors.length - 100} more" if errors.length > 100
  exit 1
end

puts "BCDice #{BCDice::VERSION}: accepted #{payload.fetch("expressionCount")} arithmetic expressions and #{payload.fetch("diceCommandCount")} additive-dice commands across #{payload.fetch("scenarioCount")} character/E.G.O states."
